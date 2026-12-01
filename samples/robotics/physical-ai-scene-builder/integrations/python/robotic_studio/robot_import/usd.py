# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Convert a UsdPhysics articulation (for example Isaac Sim / Isaac Lab robots) into robot MJCF.

Supported: rigid bodies (mass, centre of mass, principal inertia), revolute / prismatic / fixed /
spherical joints with limits and ``DriveAPI`` gains, a floating or world-fixed base, visual meshes
(base colour per material, instanced prototypes), and collision primitives and meshes.
Everything else (textures, PBR maps, sensors, D6 and distance joints, closed loops, mimic joints,
lights, cameras) is dropped with a warning.

Conventions chosen for stability and for the editor's robot insertion:

* A joint's zero is moved to a pose inside its limits (the authored joint state, else 0 clamped to
  the limits), so ``ctrl = 0`` holds that pose and the range stays around zero.
* Drive gains are capped to what MuJoCo's explicit actuator integration can hold at the default
  timestep for the inertia the joint moves; PhysX files often carry near-infinite gains.
* Robot geoms collide with the rest of the scene but not with each other; MuJoCo already skips
  parent-child pairs, and Isaac exports often overlap neighbouring collision shapes.
* A floating robot starts with its lowest collision point on the ground plane of the robot frame.

The input is untrusted: every USD layer must live inside ``root`` and textures are never read.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from robotic_studio.robot_import import (
    RobotImport,
    RobotImportError,
    validate_with_mujoco,
    write_result,
)
from robotic_studio.robot_import.stl import cluster_simplify, write_binary_stl
from robotic_studio.usd_import import (
    MAX_TRIANGLES,
    USD_EXTENSIONS,
    UsdImportError,
    _display_color,
    _import_pxr,
    _Material,
    _material_from_prim,
    _subset_materials,
    _triangulate,
)
from robotic_studio.xml_utils import ElementTree as ET

MAX_COLLISION_TRIANGLES = 1500
FLOOR_CLEARANCE = 0.001
# MuJoCo's default timestep; drive gains are capped for scenes that keep it.
REFERENCE_TIMESTEP = 0.002
# Stands in for the rotor inertia a USD file does not carry; keeps light links stable.
ARMATURE = 0.01
# A one-sided joint limit gets this far on its open side (radians or stage units).
OPEN_RANGE = 100.0
# PhysX stores "unlimited" as FLT_MAX.
UNLIMITED = 1e30
DENSITY = 1000.0

_AXES = {"X": np.array([1.0, 0.0, 0.0]), "Y": np.array([0.0, 1.0, 0.0]), "Z": np.array([0.0, 0.0, 1.0])}
# Rotations taking MuJoCo's cylinder axis (z) onto the USD cylinder axis.
_Z_TO_AXIS = {
    "X": np.array([[0.0, 0.0, 1.0], [0.0, 1.0, 0.0], [-1.0, 0.0, 0.0]]),
    "Y": np.array([[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]]),
    "Z": np.eye(3),
}
_Y_UP_TO_Z_UP = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]])


def _name(raw: str, taken: set[str], fallback: str = "item") -> str:
    base = "".join(c if c.isalnum() or c in "_-" else "_" for c in raw).strip("_") or fallback
    name, index = base, 2
    while name in taken:
        name, index = f"{base}_{index}", index + 1
    taken.add(name)
    return name


def _num(value: float) -> str:
    return f"{float(value):.7g}"


def _vec(values) -> str:
    return " ".join(_num(v) for v in values)


def _rotation_from_quat(w: float, x: float, y: float, z: float) -> np.ndarray:
    norm = math.sqrt(w * w + x * x + y * y + z * z)
    if norm < 1e-12:
        return np.eye(3)
    w, x, y, z = w / norm, x / norm, y / norm, z / norm
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
    )


def _quat_from_rotation(rotation: np.ndarray) -> np.ndarray:
    m = rotation
    trace = m[0, 0] + m[1, 1] + m[2, 2]
    if trace > 0:
        s = math.sqrt(trace + 1.0) * 2
        q = [0.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s]
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        q = [(m[2, 1] - m[1, 2]) / s, 0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s]
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        q = [(m[0, 2] - m[2, 0]) / s, (m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s]
    else:
        s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
        q = [(m[1, 0] - m[0, 1]) / s, (m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s]
    q = np.array(q)
    q /= np.linalg.norm(q)
    return q if q[0] >= 0 else -q


def _axis_rotation(axis: np.ndarray, angle: float) -> np.ndarray:
    x, y, z = axis / np.linalg.norm(axis)
    c, s = math.cos(angle), math.sin(angle)
    k = np.array([[0.0, -z, y], [z, 0.0, -x], [-y, x, 0.0]])
    return np.eye(3) * c + s * k + (1 - c) * np.outer([x, y, z], [x, y, z])


def _frame(position: np.ndarray, rotation: np.ndarray) -> np.ndarray:
    matrix = np.eye(4)
    matrix[:3, :3] = rotation
    matrix[:3, 3] = position
    return matrix


def _finite(value, default=None):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) and abs(number) < UNLIMITED else default


def _within(path: str, root: Path) -> bool:
    outer = path.split("[", 1)[0]  # packaged layers resolve to "<package.usdz>[inner/path.usd]"
    try:
        Path(outer).resolve().relative_to(root)
    except (ValueError, OSError):
        return False
    return True


def find_entry(root: Path) -> tuple[Path, list[str]]:
    """The root USD layer of an uploaded folder: the one no other layer pulls in."""
    root = root.resolve()
    candidates = sorted(
        path
        for path in root.rglob("*")
        if path.is_file() and path.suffix.lower() in USD_EXTENSIONS and not path.is_symlink()
    )
    if not candidates:
        raise RobotImportError("No USD file (.usd, .usda, .usdc, .usdz) was found in the upload.")
    if len(candidates) == 1:
        return candidates[0], []
    _, Sdf, _, _, _, _ = _import_pxr()
    referenced: set[Path] = set()
    for path in candidates:
        if path.suffix.lower() == ".usdz":
            continue
        try:
            layer = Sdf.Layer.FindOrOpen(str(path))
        except Exception:
            layer = None
        if layer is None:
            continue
        for dependency in layer.GetCompositionAssetDependencies():
            resolved = Sdf.ComputeAssetPathRelativeToLayer(layer, dependency) if dependency else ""
            if resolved:
                referenced.add(Path(resolved.split("[", 1)[0]).resolve())
    roots = [path for path in candidates if path.resolve() not in referenced] or candidates
    roots.sort(key=lambda p: (p.suffix.lower() == ".usdz", len(p.relative_to(root).parts), str(p)))
    notes = []
    if len(roots) > 1:
        others = ", ".join(str(p.relative_to(root)) for p in roots[1:4])
        notes.append(
            f"The upload has several root USD files; imported {roots[0].relative_to(root)} "
            f"(also found: {others})."
        )
    return roots[0], notes


@dataclass
class _Edge:
    """A UsdPhysics joint between two bodies (parent None = the world)."""

    prim: object
    parent: str | None
    child: str
    parent_frame: np.ndarray
    child_frame: np.ndarray


@dataclass
class _JointPlan:
    """How one traversed joint appears in MJCF; ``kind`` None means welded."""

    kind: str | None
    prim: object = None
    axis: np.ndarray | None = None
    # Absolute limits (radians, or stage units for sliders) and the pose the joint starts in.
    bounds: tuple[float, float] | None = None
    default: float = 0.0
    # The default was moved because zero is outside the limits.
    clamped: bool = False
    parent_frame: np.ndarray = field(default_factory=lambda: np.eye(4))
    child_frame: np.ndarray = field(default_factory=lambda: np.eye(4))

    @property
    def limits(self) -> tuple[float, float] | None:
        """The range around the default pose, which becomes the joint's zero."""
        if self.bounds is None:
            return None
        return self.bounds[0] - self.default, self.bounds[1] - self.default

    def motion(self, zero: bool = False) -> np.ndarray:
        angle = 0.0 if zero else self.default
        if self.kind == "hinge":
            return _frame(np.zeros(3), _axis_rotation(self.axis, angle))
        if self.kind == "slide":
            return _frame(self.axis * angle, np.eye(3))
        return np.eye(4)


@dataclass
class _Node:
    """A body in the joint tree, with its frame in the parent's and in the root's (stage units)."""

    path: str
    plan: _JointPlan | None
    children: list = field(default_factory=list)
    to_parent: np.ndarray = field(default_factory=lambda: np.eye(4))
    to_root: np.ndarray = field(default_factory=lambda: np.eye(4))

    def pose(self, parent_to_root: np.ndarray, zero: bool = False) -> None:
        """Place this body and its subtree; ``zero`` ignores the default pose of every joint."""
        if self.plan is not None:
            plan = self.plan
            self.to_parent = plan.parent_frame @ plan.motion(zero) @ np.linalg.inv(plan.child_frame)
        self.to_root = parent_to_root @ self.to_parent
        for child in self.children:
            child.pose(self.to_root, zero)

    def walk(self):
        yield self
        for child in self.children:
            yield from child.walk()


@dataclass
class _Shape:
    """A primitive or collision-hull geom in its body's frame (metres)."""

    kind: str  # box | sphere | ellipsoid | cylinder | capsule | mesh
    position: np.ndarray
    rotation: np.ndarray
    size: tuple = ()
    vertices: np.ndarray | None = None
    triangles: np.ndarray | None = None
    rgba: tuple | None = None
    friction: float | None = None

    def half_extents(self) -> np.ndarray:
        """A bound in the shape's own frame."""
        if self.kind in ("box", "ellipsoid"):
            return np.array(self.size)
        if self.kind == "sphere":
            return np.full(3, self.size[0])
        extra = self.size[0] if self.kind == "capsule" else 0.0
        return np.array([self.size[0], self.size[0], self.size[1] + extra])


@dataclass
class _BodyGeometry:
    visual_meshes: list = field(default_factory=list)  # (rgba, vertices, triangles)
    visual_shapes: list = field(default_factory=list)
    colliders: list = field(default_factory=list)


class _NoTextures:
    """Textures are dropped; materials keep their constant colour."""

    def __init__(self) -> None:
        self.skipped = 0

    def read(self, resolved: str):
        self.skipped += 1
        return None


def _local_frame(position_attr, rotation_attr) -> np.ndarray:
    position = np.array(position_attr.Get() or (0, 0, 0), dtype=np.float64)
    rotation = rotation_attr.Get()
    matrix = (
        _rotation_from_quat(rotation.GetReal(), *rotation.GetImaginary())
        if rotation is not None
        else np.eye(3)
    )
    return _frame(position, matrix)


def _mesh_moments(vertices: np.ndarray, triangles: np.ndarray):
    """Volume, first moment and second-moment matrix about the origin (unit density)."""
    a, b, c = (vertices[triangles[:, i]] for i in range(3))
    volume = np.einsum("ij,ij->i", a, np.cross(b, c)) / 6.0
    total = np.array([volume.sum()])
    sign = -1.0 if total[0] < 0 else 1.0
    s = a + b + c
    first = (volume[:, None] * s / 4.0).sum(axis=0)
    weight = volume / 20.0
    second = sum(np.einsum("i,ij,ik->jk", weight, p, p) for p in (a, b, c, s))
    return sign * total[0], sign * first, sign * second


def _shape_moments(shape: _Shape):
    if shape.kind == "mesh":
        return _mesh_moments(shape.vertices, shape.triangles)
    if shape.kind == "box":
        half = np.array(shape.size)
        volume = 8.0 * float(np.prod(half))
        local = np.diag(volume / 3.0 * half**2)
    elif shape.kind == "ellipsoid":
        half = np.array(shape.size)
        volume = 4.0 / 3.0 * math.pi * float(np.prod(half))
        local = np.diag(volume / 5.0 * half**2)
    elif shape.kind == "sphere":
        radius = shape.size[0]
        volume = 4.0 / 3.0 * math.pi * radius**3
        local = np.eye(3) * volume * radius**2 / 5.0
    else:  # a capsule is bounded by the cylinder that includes its caps
        radius, half_height = shape.size[0], shape.size[1] + (shape.size[0] if shape.kind == "capsule" else 0.0)
        volume = 2.0 * math.pi * radius**2 * half_height
        local = np.diag([volume * radius**2 / 4.0, volume * radius**2 / 4.0, volume * half_height**2 / 3.0])
    second = shape.rotation @ local @ shape.rotation.T + volume * np.outer(shape.position, shape.position)
    return volume, volume * shape.position, second


def convert_usd_robot(
    source: str | Path,
    *,
    root: str | Path | None = None,
    mesh_prefix: str = "",
    name: str | None = None,
    max_collision_triangles: int = MAX_COLLISION_TRIANGLES,
) -> RobotImport:
    """Convert the articulation in a USD file into robot MJCF and STL meshes."""
    _, Sdf, Usd, UsdGeom, UsdPhysics, UsdShade = _import_pxr()
    entry = Path(source).resolve()
    sandbox = Path(root).resolve() if root else entry.parent
    if not entry.is_file() or entry.suffix.lower() not in USD_EXTENSIONS:
        raise RobotImportError(f"Expected a {'/'.join(USD_EXTENSIONS)} file: {entry.name}")
    if not _within(str(entry), sandbox):
        raise RobotImportError("The USD file is outside the upload.")
    warnings: list[str] = []
    try:
        stage = Usd.Stage.Open(str(entry))
    except Exception as error:
        raise RobotImportError(f"Could not open the USD file: {error}") from error
    if stage is None:
        raise RobotImportError("Could not open the USD file.")
    for layer in stage.GetUsedLayers():
        if layer.realPath and not _within(layer.realPath, sandbox):
            raise RobotImportError(
                f"The USD file references a layer outside the upload: {layer.identifier}"
            )

    up_axis = str(UsdGeom.GetStageUpAxis(stage))
    mpu = float(UsdGeom.GetStageMetersPerUnit(stage) or 1.0)
    kpu = float(UsdPhysics.GetStageKilogramsPerUnit(stage) or 1.0)
    up_rotation = _Y_UP_TO_Z_UP if up_axis == "Y" else np.eye(3)
    predicate = Usd.TraverseInstanceProxies(Usd.PrimDefaultPredicate)
    xforms = UsdGeom.XformCache(Usd.TimeCode.Default())

    def world(prim) -> np.ndarray:
        return np.array(xforms.GetLocalToWorldTransform(prim), dtype=np.float64).T

    # --- rigid bodies and joints -------------------------------------------------------------
    body_prims: dict[str, object] = {}
    for prim in Usd.PrimRange(stage.GetPseudoRoot(), predicate):
        if prim.HasAPI(UsdPhysics.RigidBodyAPI):
            body_prims[str(prim.GetPath())] = prim
    if not body_prims:
        raise RobotImportError("This USD file has no UsdPhysics rigid bodies; it is not a robot.")

    def owner(path) -> str | None:
        prim = stage.GetPrimAtPath(path)
        while prim and prim.IsValid() and not prim.IsPseudoRoot():
            if str(prim.GetPath()) in body_prims:
                return str(prim.GetPath())
            prim = prim.GetParent()
        return None

    edges: list[_Edge] = []
    for prim in Usd.PrimRange(stage.GetPseudoRoot(), predicate):
        if not prim.IsA(UsdPhysics.Joint):
            continue
        joint = UsdPhysics.Joint(prim)
        if joint.GetJointEnabledAttr().Get() is False:
            continue
        targets0 = joint.GetBody0Rel().GetTargets()
        targets1 = joint.GetBody1Rel().GetTargets()
        body0 = owner(targets0[0]) if targets0 else None
        body1 = owner(targets1[0]) if targets1 else None
        if body0 is None and body1 is None:
            continue
        frame0 = _local_frame(joint.GetLocalPos0Attr(), joint.GetLocalRot0Attr())
        frame1 = _local_frame(joint.GetLocalPos1Attr(), joint.GetLocalRot1Attr())
        if body1 is None:  # authored from the child's side
            body0, body1, frame0, frame1 = None, body0, frame1, frame0
        edges.append(_Edge(prim, body0, body1, frame0, frame1))

    # --- pick the robot: the articulation, else the largest connected set of bodies ----------
    adjacency: dict[str, list[_Edge]] = {path: [] for path in body_prims}
    for edge in edges:
        adjacency[edge.child].append(edge)
        if edge.parent is not None:
            adjacency[edge.parent].append(edge)

    def connected(start: str) -> set[str]:
        seen, stack = {start}, [start]
        while stack:
            current = stack.pop()
            for edge in adjacency[current]:
                other = edge.parent if edge.child == current else edge.child
                if other is not None and other not in seen:
                    seen.add(other)
                    stack.append(other)
        return seen

    components: list[set[str]] = []
    unvisited = set(body_prims)
    for path in body_prims:
        if path in unvisited:
            group = connected(path)
            unvisited -= group
            components.append(group)
    components.sort(
        key=lambda group: (
            any(body_prims[p].HasAPI(UsdPhysics.ArticulationRootAPI) for p in group),
            len(group),
        ),
        reverse=True,
    )
    members = components[0]
    if len(components) > 1:
        left_out = sum(len(group) for group in components[1:])
        warnings.append(f"Skipped {left_out} rigid bodies that are not connected to the robot.")

    world_edges = [e for e in edges if e.parent is None and e.child in members]
    articulation_roots = sorted(
        p for p in members if body_prims[p].HasAPI(UsdPhysics.ArticulationRootAPI)
    )
    has_parent = {e.child for e in edges if e.parent is not None and e.child in members}
    if world_edges:
        root_path = world_edges[0].child
    elif articulation_roots:
        root_path = articulation_roots[0]
    else:
        root_path = sorted(members - has_parent or members)[0]
    floating = not world_edges
    if world_edges and not world_edges[0].prim.IsA(UsdPhysics.FixedJoint):
        warnings.append("The joint to the world is not fixed; the robot base is treated as fixed.")

    # --- geometry per body -------------------------------------------------------------------
    material_cache: dict = {}
    textures = _NoTextures()
    counts = {"visual": 0, "collision": 0}

    def prim_color(prim) -> tuple[float, float, float, float]:
        bound, _ = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()
        if bound:
            return _material_from_prim(bound.GetPrim(), Sdf, UsdShade, textures, material_cache).color
        if prim.IsA(UsdGeom.Mesh):
            color = _display_color(UsdGeom.Mesh(prim), UsdGeom)
            if color:
                return color
        else:
            values = UsdGeom.Gprim(prim).GetDisplayColorAttr().Get()
            if values is not None and len(values):
                rgb = np.asarray(values, dtype=np.float64).reshape(-1, 3).mean(axis=0)
                return (*[round(float(c), 6) for c in rgb], 1.0)
        return _Material().color

    def physics_friction(prim) -> float | None:
        bound, _ = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial("physics")
        if not bound or not bound.GetPrim().HasAPI(UsdPhysics.MaterialAPI):
            return None
        api = UsdPhysics.MaterialAPI(bound.GetPrim())
        for attribute in (api.GetDynamicFrictionAttr(), api.GetStaticFrictionAttr()):
            value = _finite(attribute.Get())
            if value is not None and value >= 0:
                return value
        return None

    def mesh_pieces(prim, to_body: np.ndarray) -> list[tuple]:
        """The mesh split by material as (rgba, vertices in metres, triangles)."""
        mesh = UsdGeom.Mesh(prim)
        points = mesh.GetPointsAttr().Get()
        face_counts = mesh.GetFaceVertexCountsAttr().Get()
        indices = mesh.GetFaceVertexIndicesAttr().Get()
        if not points or not face_counts or not indices:
            return []
        points = np.asarray(points, dtype=np.float64)
        face_counts = np.asarray(face_counts, dtype=np.int64)
        indices = np.asarray(indices, dtype=np.int64)
        if indices.max() >= len(points) or indices.min() < 0 or face_counts.sum() != len(indices):
            warnings.append(f"Skipped malformed mesh {prim.GetPath()}")
            return []
        linear = to_body[:3, :3]
        vertices = (points @ linear.T + to_body[:3, 3]) * mpu
        flip = (np.linalg.det(linear) < 0) != (
            mesh.GetOrientationAttr().Get() == UsdGeom.Tokens.leftHanded
        )
        c0, c1, c2, face = _triangulate(face_counts)
        if flip:
            c1, c2 = c2, c1
        face_owner, subsets = _subset_materials(mesh, len(face_counts), UsdGeom, UsdShade)
        default_color = prim_color(prim)
        subset_colors = []
        for subset in subsets:
            bound, _ = UsdShade.MaterialBindingAPI(subset).ComputeBoundMaterial()
            subset_colors.append(
                _material_from_prim(bound.GetPrim(), Sdf, UsdShade, textures, material_cache).color
                if bound
                else default_color
            )
        pieces = []
        triangle_owner = face_owner[face]
        for slot in np.unique(triangle_owner):
            selected = triangle_owner == slot
            corners = np.stack([c0[selected], c1[selected], c2[selected]], axis=1)
            unique, inverse = np.unique(indices[corners].reshape(-1), return_inverse=True)
            pieces.append(
                (
                    default_color if slot < 0 else subset_colors[slot],
                    vertices[unique],
                    inverse.reshape(-1, 3),
                )
            )
        return pieces

    def primitive_shape(prim, to_body: np.ndarray) -> _Shape | None:
        linear = to_body[:3, :3]
        scale = np.linalg.norm(linear, axis=0)
        if np.any(scale < 1e-9):
            return None
        rotation = linear / scale
        if np.linalg.det(rotation) < 0:
            rotation[:, 0] *= -1
        position = to_body[:3, 3] * mpu
        scale = scale * mpu
        if prim.IsA(UsdGeom.Cube):
            edge = _finite(UsdGeom.Cube(prim).GetSizeAttr().Get(), 2.0)
            return _Shape("box", position, rotation, tuple(edge / 2 * scale))
        if prim.IsA(UsdGeom.Sphere):
            radius = _finite(UsdGeom.Sphere(prim).GetRadiusAttr().Get(), 1.0)
            if scale.max() / scale.min() > 1.01:
                return _Shape("ellipsoid", position, rotation, tuple(radius * scale))
            return _Shape("sphere", position, rotation, (radius * float(scale.mean()),))
        if prim.IsA(UsdGeom.Cylinder) or prim.IsA(UsdGeom.Capsule):
            capsule = prim.IsA(UsdGeom.Capsule)
            api = UsdGeom.Capsule(prim) if capsule else UsdGeom.Cylinder(prim)
            axis = str(api.GetAxisAttr().Get() or "Z")
            radius = _finite(api.GetRadiusAttr().Get(), 1.0)
            height = _finite(api.GetHeightAttr().Get(), 2.0)
            index = "XYZ".index(axis)
            across = float(np.mean([scale[i] for i in range(3) if i != index]))
            return _Shape(
                "capsule" if capsule else "cylinder",
                position,
                rotation @ _Z_TO_AXIS[axis],
                (radius * across, height / 2 * float(scale[index])),
            )
        warnings.append(f"Skipped unsupported shape {prim.GetTypeName()} at {prim.GetPath()}")
        return None

    geometry: dict[str, _BodyGeometry] = {}
    for path in members:
        body_prim = body_prims[path]
        body_world = world(body_prim)
        inverse_body = np.linalg.inv(body_world)
        if np.any(np.abs(np.linalg.norm(body_world[:3, :3], axis=0) - 1.0) > 1e-3):
            warnings.append(
                f"Body {body_prim.GetName()} is scaled in the USD file; the scale is baked into its geometry."
            )
        result = _BodyGeometry()
        walker = iter(Usd.PrimRange(body_prim, predicate))
        for prim in walker:
            if prim.GetPath() != body_prim.GetPath() and str(prim.GetPath()) in body_prims:
                walker.PruneChildren()
                continue
            if not prim.IsA(UsdGeom.Gprim):
                continue
            imageable = UsdGeom.Imageable(prim)
            collides = prim.HasAPI(UsdPhysics.CollisionAPI) and (
                UsdPhysics.CollisionAPI(prim).GetCollisionEnabledAttr().Get() is not False
            )
            rendered = imageable.ComputeVisibility() != UsdGeom.Tokens.invisible and (
                imageable.ComputePurpose() in (UsdGeom.Tokens.default_, UsdGeom.Tokens.render)
            )
            if not (collides or rendered):
                continue
            to_body = inverse_body @ world(prim)
            if prim.IsA(UsdGeom.Mesh):
                pieces = mesh_pieces(prim, to_body)
                if rendered:
                    result.visual_meshes.extend(pieces)
                    counts["visual"] += sum(len(piece[2]) for piece in pieces)
                    if counts["visual"] > MAX_TRIANGLES:
                        raise RobotImportError(
                            f"The robot exceeds the {MAX_TRIANGLES} triangle import limit."
                        )
                if collides and pieces:
                    offset, vertices, triangles = 0, [], []
                    for _, piece_vertices, piece_triangles in pieces:
                        vertices.append(piece_vertices)
                        triangles.append(piece_triangles + offset)
                        offset += len(piece_vertices)
                    result.colliders.append(
                        _Shape(
                            "mesh",
                            np.zeros(3),
                            np.eye(3),
                            vertices=np.concatenate(vertices),
                            triangles=np.concatenate(triangles),
                            friction=physics_friction(prim),
                        )
                    )
                continue
            shape = primitive_shape(prim, to_body)
            if shape is None:
                continue
            if rendered:
                result.visual_shapes.append(
                    _Shape(shape.kind, shape.position, shape.rotation, shape.size, rgba=prim_color(prim))
                )
            if collides:
                shape.friction = physics_friction(prim)
                result.colliders.append(shape)
        geometry[path] = result

    # --- mass properties ---------------------------------------------------------------------
    estimated_mass: list[str] = []
    estimated_inertia: list[str] = []

    def bounds(geo: _BodyGeometry) -> tuple[np.ndarray, np.ndarray] | None:
        clouds = [v for _, v, _ in geo.visual_meshes]
        clouds += [c.vertices for c in geo.colliders if c.vertices is not None]
        for shape in geo.visual_shapes + [c for c in geo.colliders if c.vertices is None]:
            corners = np.array([[-1.0, -1.0, -1.0], [1.0, 1.0, 1.0]]) * shape.half_extents()
            clouds.append(shape.position + corners)
        if not clouds:
            return None
        points = np.concatenate(clouds)
        return points.min(axis=0), points.max(axis=0)

    def inertial(path: str) -> dict:
        prim = body_prims[path]
        geo = geometry[path]
        extent = bounds(geo)
        volume, first, second = 0.0, np.zeros(3), np.zeros((3, 3))
        for shape in geo.colliders:
            v, f, s = _shape_moments(shape)
            volume, first, second = volume + v, first + f, second + s
        mass, center, diagonal, rotation = 0.0, None, None, np.eye(3)
        if prim.HasAPI(UsdPhysics.MassAPI):
            api = UsdPhysics.MassAPI(prim)
            mass = (_finite(api.GetMassAttr().Get(), 0.0) or 0.0) * kpu
            com = api.GetCenterOfMassAttr().Get()
            if com is not None and all(_finite(c) is not None for c in com):
                center = np.array(com, dtype=np.float64) * mpu
            inertia = api.GetDiagonalInertiaAttr().Get()
            if inertia is not None and all((_finite(i) or 0.0) > 0 for i in inertia):
                diagonal = np.array(inertia, dtype=np.float64) * kpu * mpu * mpu
            axes = api.GetPrincipalAxesAttr().Get()
            if axes is not None:
                rotation = _rotation_from_quat(axes.GetReal(), *axes.GetImaginary())
        size = (extent[1] - extent[0]) if extent else np.full(3, 0.05)
        if mass <= 0:
            mass = max(0.001, DENSITY * (volume if volume > 0 else float(np.prod(size))))
            estimated_mass.append(prim.GetName())
        if center is None:
            if volume > 0:
                center = first / volume
            else:
                center = (extent[0] + extent[1]) / 2 if extent else np.zeros(3)
        if diagonal is None:
            estimated_inertia.append(prim.GetName())
            if volume > 0:
                # PhysX derives the inertia of a body without one from its collision shapes.
                moment = second - np.outer(first, center) - np.outer(center, first) + volume * np.outer(center, center)
                tensor = (np.trace(moment) * np.eye(3) - moment) * (mass / volume)
                values, vectors = np.linalg.eigh(tensor)
                if np.linalg.det(vectors) < 0:
                    vectors[:, 0] *= -1
                diagonal, rotation = np.maximum(values, mass * 1e-7), vectors
            else:
                diagonal = np.maximum(
                    mass
                    / 12.0
                    * np.array(
                        [size[1] ** 2 + size[2] ** 2, size[0] ** 2 + size[2] ** 2, size[0] ** 2 + size[1] ** 2]
                    ),
                    mass * 1e-6,
                )
                rotation = np.eye(3)
        low, middle, high = np.sort(diagonal)
        if low + middle < high:  # MuJoCo requires the triangle inequality
            diagonal = np.minimum(diagonal, low + middle)
        return {"mass": mass, "pos": center, "diag": diagonal, "quat": _quat_from_rotation(rotation), "rot": rotation}

    masses = {path: inertial(path) for path in members}
    if estimated_mass:
        warnings.append(
            f"{len(estimated_mass)} bodies have no mass; estimated from their collision shapes at {DENSITY:g} kg/m3."
        )
    if estimated_inertia:
        warnings.append(f"{len(estimated_inertia)} bodies have no inertia; estimated from their collision shapes.")

    # --- joints and the body tree ------------------------------------------------------------
    unsupported_joints: set[str] = set()

    def plan_joint(edge: _Edge, forward: bool) -> _JointPlan:
        """The joint seen in its traversal direction, with its default pose chosen."""
        sign = 1.0 if forward else -1.0
        parent_frame = edge.parent_frame if forward else edge.child_frame
        child_frame = edge.child_frame if forward else edge.parent_frame
        prim = edge.prim
        if prim.IsA(UsdPhysics.RevoluteJoint) or prim.IsA(UsdPhysics.PrismaticJoint):
            revolute = prim.IsA(UsdPhysics.RevoluteJoint)
            api = UsdPhysics.RevoluteJoint(prim) if revolute else UsdPhysics.PrismaticJoint(prim)
            axis = sign * _AXES[str(api.GetAxisAttr().Get() or "X")]
            unit = math.pi / 180.0 if revolute else 1.0
            low = _finite(api.GetLowerLimitAttr().Get())
            high = _finite(api.GetUpperLimitAttr().Get())
            low = None if low is None else low * unit
            high = None if high is None else high * unit
            if low is not None and high is not None and low >= high:
                low = high = None
            if not forward:
                low, high = (None if high is None else -high), (None if low is None else -low)
            if low is not None or high is not None:
                low = -OPEN_RANGE if low is None else low
                high = OPEN_RANGE if high is None else high
            state = prim.GetAttribute(
                "state:angular:physics:position" if revolute else "state:linear:physics:position"
            )
            authored = _finite(state.Get()) if state and state.HasValue() else None
            default = 0.0 if authored is None else sign * authored * unit
            clamped = False
            if low is not None and not low <= default <= high:
                default, clamped = min(max(default, low), high), authored is None
            return _JointPlan(
                kind="hinge" if revolute else "slide",
                prim=prim,
                axis=axis,
                bounds=None if low is None else (low, high),
                default=default,
                clamped=clamped,
                parent_frame=parent_frame,
                child_frame=child_frame,
            )
        if prim.IsA(UsdPhysics.SphericalJoint):
            return _JointPlan(kind="ball", prim=prim, parent_frame=parent_frame, child_frame=child_frame)
        if not prim.IsA(UsdPhysics.FixedJoint):
            unsupported_joints.add(str(prim.GetTypeName()))
        return _JointPlan(kind=None, prim=prim, parent_frame=parent_frame, child_frame=child_frame)

    reached: set[str] = set()
    tree_edges: set[int] = set()

    def grow(path: str, plan: _JointPlan | None) -> _Node:
        reached.add(path)
        node = _Node(path, plan)
        for edge in adjacency[path]:
            forward = edge.parent == path
            other = edge.child if forward else edge.parent
            if other is None or other == path or other not in members or other in reached:
                continue
            tree_edges.add(id(edge))
            node.children.append(grow(other, plan_joint(edge, forward)))
        return node

    tree = grow(root_path, None)
    tree.pose(np.eye(4), zero=True)

    def compensate(node: _Node, hinge_above: _Node | None) -> None:
        """Offset the joint above a knee-like joint so the limb below it stays under its root.

        Where zero is outside a hinge's limits (a knee that cannot straighten), moving only that
        joint swings the foot away from the hip and tips a free-standing robot. The nearest hinge
        above it with a parallel axis takes half the opposite angle, which keeps equal-length links
        vertical in total.
        """
        plan = node.plan
        if plan is not None and plan.kind == "hinge":
            if plan.clamped and hinge_above is not None and hinge_above.plan.default == 0.0:
                axis = node.to_root[:3, :3] @ (plan.child_frame[:3, :3] @ plan.axis)
                above = hinge_above.plan
                above_axis = hinge_above.to_root[:3, :3] @ (above.child_frame[:3, :3] @ above.axis)
                alignment = float(axis @ above_axis)
                if abs(alignment) > 0.999:
                    wanted = -plan.default / 2 * (1.0 if alignment > 0 else -1.0)
                    if above.bounds is not None:
                        wanted = min(max(wanted, above.bounds[0]), above.bounds[1])
                    above.default = wanted
                    compensated.append(above.prim.GetName())
            hinge_above = node
        for child in node.children:
            compensate(child, hinge_above)

    compensated: list[str] = []
    compensate(tree, None)
    tree.pose(np.eye(4))
    shifted = [n.plan.prim.GetName() for n in tree.walk() if n.plan and abs(n.plan.default) > 1e-9]

    def moved_inertia(node: _Node) -> float:
        """Inertia (or mass, for a slider) of the links the joint moves at the default pose."""
        plan = node.plan
        rotation, translation = node.to_root[:3, :3], node.to_root[:3, 3] * mpu
        if plan.kind == "slide":
            return sum(masses[n.path]["mass"] for n in node.walk())
        axis = rotation @ (plan.child_frame[:3, :3] @ plan.axis)
        anchor = rotation @ (plan.child_frame[:3, 3] * mpu) + translation
        total = 0.0
        for member in node.walk():
            props = masses[member.path]
            member_rotation = member.to_root[:3, :3]
            center = member_rotation @ props["pos"] + member.to_root[:3, 3] * mpu
            principal = member_rotation @ props["rot"]
            tensor = principal @ np.diag(props["diag"]) @ principal.T
            lever = np.cross(center - anchor, axis)
            total += float(axis @ tensor @ axis) + props["mass"] * float(lever @ lever)
        return total

    def joint_armature(node: _Node) -> float:
        """Rotor inertia: what Isaac's JointEquivalentInertia adds to the links, else a small default."""
        if node.plan.kind != "hinge":
            return ARMATURE
        attribute = node.plan.prim.GetAttribute("physics:JointEquivalentInertia")
        equivalent = _finite(attribute.Get()) if attribute else None
        if equivalent is None or equivalent <= 0:
            return ARMATURE
        return max(ARMATURE, equivalent * kpu * mpu * mpu - moved_inertia(node))

    # --- MJCF --------------------------------------------------------------------------------
    model_name = _name(
        name or (stage.GetDefaultPrim().GetName() if stage.HasDefaultPrim() else entry.stem),
        set(),
        "robot",
    )
    body_names: set[str] = set()
    joint_names: set[str] = set()
    mesh_names: set[str] = set()
    meshes: dict[str, bytes] = {}
    materials: dict[tuple, str] = {}
    stats = {"bodies": 0, "joints": 0, "actuators": 0}
    capped: list[str] = []
    lowest = {"collision": math.inf, "visual": math.inf}

    mujoco = ET.Element("mujoco", model=model_name)
    ET.SubElement(mujoco, "compiler", angle="radian", autolimits="true")
    defaults = ET.SubElement(ET.SubElement(mujoco, "default"), "default", {"class": model_name})
    ET.SubElement(defaults, "joint", armature=_num(ARMATURE))
    ET.SubElement(
        ET.SubElement(defaults, "default", {"class": "visual"}),
        "geom",
        contype="0",
        conaffinity="0",
        group="2",
    )
    # Collision groups are hidden in the editor; show them when the file has nothing else to draw.
    has_visuals = counts["visual"] > 0 or any(geo.visual_shapes for geo in geometry.values())
    if not has_visuals:
        warnings.append("This robot has no visual geometry; its collision shapes are shown instead.")
    ET.SubElement(
        ET.SubElement(defaults, "default", {"class": "collision"}),
        "geom",
        group="3" if has_visuals else "2",
        contype="1",
        conaffinity="0",
    )
    asset = ET.SubElement(mujoco, "asset")
    worldbody = ET.SubElement(mujoco, "worldbody")
    actuators = ET.SubElement(mujoco, "actuator")

    def material_name(rgba) -> str:
        key = tuple(round(float(c), 4) for c in rgba)
        if key not in materials:
            materials[key] = f"material_{len(materials) + 1}"
            ET.SubElement(asset, "material", name=materials[key], rgba=_vec(key))
        return materials[key]

    def add_mesh(label: str, vertices: np.ndarray, triangles: np.ndarray) -> str:
        stem = _name(f"{mesh_prefix}{label}", mesh_names, "mesh")
        meshes[f"{stem}.stl"] = write_binary_stl(vertices, triangles)
        ET.SubElement(asset, "mesh", name=stem, file=f"{stem}.stl", inertia="shell")
        return stem

    def track(kind: str, points: np.ndarray, to_root: np.ndarray) -> None:
        moved = (points @ to_root[:3, :3].T + to_root[:3, 3] * mpu) @ up_rotation.T
        lowest[kind] = min(lowest[kind], float(moved[:, 2].min()))

    def emit_shape(parent: ET.Element, shape: _Shape, kind: str, to_root: np.ndarray) -> None:
        attributes = {"class": kind, "type": shape.kind, "size": _vec(shape.size)}
        if np.linalg.norm(shape.position) > 1e-12:
            attributes["pos"] = _vec(shape.position)
        if not np.allclose(shape.rotation, np.eye(3), atol=1e-9):
            attributes["quat"] = _vec(_quat_from_rotation(shape.rotation))
        if kind == "visual":
            attributes["material"] = material_name(shape.rgba or _Material().color)
        elif shape.friction is not None:
            attributes["friction"] = f"{_num(shape.friction)} 0.005 0.0001"
        ET.SubElement(parent, "geom", attributes)
        corners = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)])
        corners = corners * shape.half_extents()
        track(kind, corners @ shape.rotation.T + shape.position, to_root)

    def emit_geometry(parent: ET.Element, label: str, geo: _BodyGeometry, to_root: np.ndarray) -> None:
        grouped: dict[tuple, list] = {}
        for rgba, vertices, triangles in geo.visual_meshes:
            key = tuple(round(float(c), 4) for c in rgba)
            grouped.setdefault(key, []).append((vertices, triangles))
        for index, (rgba, parts) in enumerate(grouped.items()):
            offset, vertices, triangles = 0, [], []
            for part_vertices, part_triangles in parts:
                vertices.append(part_vertices)
                triangles.append(part_triangles + offset)
                offset += len(part_vertices)
            all_vertices, all_triangles = np.concatenate(vertices), np.concatenate(triangles)
            mesh = add_mesh(f"{label}_visual_{index}", all_vertices, all_triangles)
            ET.SubElement(
                parent, "geom", {"class": "visual"}, type="mesh", mesh=mesh, material=material_name(rgba)
            )
            track("visual", all_vertices, to_root)
        for shape in geo.visual_shapes:
            emit_shape(parent, shape, "visual", to_root)
        for index, shape in enumerate(geo.colliders):
            if shape.kind != "mesh":
                emit_shape(parent, shape, "collision", to_root)
                continue
            vertices, triangles = cluster_simplify(
                shape.vertices, shape.triangles, max_collision_triangles
            )
            if len(triangles) < 4:
                vertices, triangles = shape.vertices, shape.triangles
            counts["collision"] += len(triangles)
            mesh = add_mesh(f"{label}_collision_{index}", vertices, triangles)
            attributes = {"class": "collision", "type": "mesh", "mesh": mesh}
            if shape.friction is not None:
                attributes["friction"] = f"{_num(shape.friction)} 0.005 0.0001"
            ET.SubElement(parent, "geom", attributes)
            track("collision", vertices, to_root)

    def emit_actuator(label: str, node: _Node, armature: float) -> None:
        plan = node.plan
        hinge = plan.kind == "hinge"
        token = "angular" if hinge else "linear"
        if not plan.prim.HasAPI(UsdPhysics.DriveAPI, token):
            return
        drive = UsdPhysics.DriveAPI(plan.prim, token)
        # USD angular gains are per degree; MuJoCo's are per radian.
        gain = 180.0 / math.pi if hinge else 1.0 / mpu
        stiffness = (_finite(drive.GetStiffnessAttr().Get(), 0.0) or 0.0) * gain
        damping = (_finite(drive.GetDampingAttr().Get(), 0.0) or 0.0) * gain
        limit = _finite(drive.GetMaxForceAttr().Get())
        if stiffness <= 0 and damping <= 0:
            return
        inertia = moved_inertia(node) + (armature if hinge else 0.0)
        max_stiffness = inertia * (0.5 / REFERENCE_TIMESTEP) ** 2
        max_damping = inertia * 0.5 / REFERENCE_TIMESTEP
        if stiffness > max_stiffness or damping > max_damping:
            capped.append(label)
        stiffness, damping = min(stiffness, max_stiffness), min(damping, max_damping)
        attributes = {"name": label, "joint": label}
        if stiffness > 0:
            tag = "position"
            attributes["kp"] = _num(stiffness)
            if damping > 0:
                attributes["kv"] = _num(damping)
            if plan.limits is not None:
                scale = 1.0 if hinge else mpu
                attributes["ctrlrange"] = _vec([v * scale for v in plan.limits])
        else:
            tag = "velocity"
            attributes["kv"] = _num(damping)
        if limit is not None and limit > 0:
            attributes["forcerange"] = f"{_num(-limit)} {_num(limit)}"
        ET.SubElement(actuators, tag, attributes)
        stats["actuators"] += 1

    def emit_joint(element: ET.Element, node: _Node) -> None:
        plan = node.plan
        label = _name(plan.prim.GetName(), joint_names, "joint")
        attributes = {"name": label, "type": plan.kind, "pos": _vec(plan.child_frame[:3, 3] * mpu)}
        if plan.kind != "ball":
            axis = plan.child_frame[:3, :3] @ plan.axis
            attributes["axis"] = _vec(axis / np.linalg.norm(axis))
        if plan.limits is not None:
            scale = 1.0 if plan.kind == "hinge" else mpu
            attributes["range"] = _vec([v * scale for v in plan.limits])
        armature = joint_armature(node)
        if plan.kind == "hinge" and abs(armature - ARMATURE) > 1e-9:
            attributes["armature"] = _num(armature)
        ET.SubElement(element, "joint", attributes)
        stats["joints"] += 1
        if plan.kind != "ball":
            emit_actuator(label, node, armature)

    def emit_body(node: _Node, parent: ET.Element) -> None:
        label = _name(body_prims[node.path].GetName(), body_names, "body")
        stats["bodies"] += 1
        element = ET.SubElement(parent, "body", name=label)
        if node.plan is None:
            element.set("childclass", model_name)
        if np.linalg.norm(node.to_parent[:3, 3]) > 1e-12:
            element.set("pos", _vec(node.to_parent[:3, 3] * mpu))
        if not np.allclose(node.to_parent[:3, :3], np.eye(3), atol=1e-9):
            element.set("quat", _vec(_quat_from_rotation(node.to_parent[:3, :3])))
        if node.plan is not None and node.plan.kind is not None:
            emit_joint(element, node)
        elif node.plan is None and floating:
            ET.SubElement(element, "freejoint", name=_name(f"{label}_free", joint_names, "free"))
        props = masses[node.path]
        ET.SubElement(
            element,
            "inertial",
            pos=_vec(props["pos"]),
            mass=_num(props["mass"]),
            diaginertia=_vec(props["diag"]),
            quat=_vec(props["quat"]),
        )
        emit_geometry(element, label, geometry[node.path], node.to_root)
        for child in node.children:
            emit_body(child, element)

    emit_body(tree, worldbody)

    if len(members - reached):
        warnings.append(f"Skipped {len(members - reached)} bodies that could not be placed in the joint tree.")
    loops = [e for e in edges if e.parent in members and e.child in members and id(e) not in tree_edges]
    if loops:
        warnings.append(f"Ignored {len(loops)} closed-loop joints.")
    if unsupported_joints:
        warnings.append(
            "Joint types not supported and treated as fixed: " + ", ".join(sorted(unsupported_joints)) + "."
        )
    if shifted:
        warnings.append(
            f"{len(shifted)} joints start away from zero (zero is outside the limits of "
            f"{sum(1 for n in tree.walk() if n.plan and n.plan.clamped)}); "
            "their ranges are shifted so the start pose is 0."
        )
    if capped:
        warnings.append(
            f"Drive gains of {len(capped)} joints were lowered to what MuJoCo can hold stably at its default timestep."
        )
    if textures.skipped:
        warnings.append("Textures are not imported; materials keep their base colour.")

    root_element = worldbody[0]
    if up_axis == "Y":
        root_element.set("quat", _vec(_quat_from_rotation(up_rotation)))
    floor = lowest["collision"] if math.isfinite(lowest["collision"]) else lowest["visual"]
    if floating and math.isfinite(floor):
        root_element.set("pos", _vec([0.0, 0.0, FLOOR_CLEARANCE - floor]))
    if not len(actuators):
        mujoco.remove(actuators)
    if not len(asset):
        mujoco.remove(asset)

    ET.indent(mujoco, space="  ")
    mjcf = ET.tostring(mujoco, encoding="unicode") + "\n"
    info = {
        "name": model_name,
        "entry": entry.name,
        "bodies": stats["bodies"],
        "joints": stats["joints"],
        "actuators": stats["actuators"],
        "floatingBase": floating,
        "upAxis": up_axis,
        "metersPerUnit": mpu,
        "visualTriangles": counts["visual"],
        "collisionTriangles": counts["collision"],
        "meshFiles": len(meshes),
        "warnings": sorted(set(warnings)),
    }
    return RobotImport(name=model_name, mjcf=mjcf, meshes=meshes, info=info)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Convert a USD robot folder to MJCF and STL files.")
    parser.add_argument("input", help="Folder containing the USD robot (searched for its root layer)")
    parser.add_argument("output", help="Folder to write robot.xml, the STL meshes, and robot.json")
    parser.add_argument("--entry", help="Root USD file relative to the input folder")
    parser.add_argument("--mesh-prefix", default="", help="Prefix for every mesh file name")
    parser.add_argument("--name", help="Robot model name")
    args = parser.parse_args(argv)
    root = Path(args.input).resolve()
    try:
        notes: list[str] = []
        if args.entry:
            entry = (root / args.entry).resolve()
        else:
            entry, notes = find_entry(root)
        result = convert_usd_robot(entry, root=root, mesh_prefix=args.mesh_prefix, name=args.name)
        validate_with_mujoco(result)
    except (RobotImportError, UsdImportError) as error:
        print(f"robot-import: {error}", file=sys.stderr)
        return 2
    result.info["warnings"] = sorted({*result.info["warnings"], *notes})
    write_result(result, Path(args.output))
    print(json.dumps(result.info))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
