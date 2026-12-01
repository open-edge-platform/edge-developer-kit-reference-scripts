# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Convert an uploaded MuJoCo MJCF robot (for example from MuJoCo Menagerie) into robot MJCF.

MuJoCo itself loads the model (``<include>``, ``meshdir``, defaults, frames) and writes it back as
one self-contained document, so the robot keeps its default classes, names, tendons, equality
constraints, actuators, materials and textures. The result is then brought into the editor's robot
insertion contract (see ``robotic_studio.robot_import``):

* Scene-level content is removed: lights, floor planes and skyboxes, and the ``<option>``,
  ``<size>``, ``<visual>``, ``<statistic>``, ``<keyframe>`` and ``<extension>`` sections. The
  scene owns physics options and the viewport; the options that matter are reported as warnings.
* Mesh and texture files are copied unchanged (OBJ stays OBJ, so normals and UVs survive) to flat,
  unique names, one file per ``<mesh>``.
* Defaults that applied to the whole model move into a named class, so inserting the robot never
  changes the defaults of the scene it joins.
* World-level cameras and sites move onto a static body, because only bodies may sit in the
  ``<worldbody>`` of an inserted robot.

The input is untrusted: every referenced file must live inside ``root``.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from robotic_studio.robot_import import RobotImport, RobotImportError, write_result
from robotic_studio.xml_utils import ElementTree as ET
from robotic_studio.xml_utils import parse_xml

MAX_XML_BYTES = 32 * 1024 * 1024
MAX_ALTERNATIVES = 8
# The number of ranked robot files tried before an upload is reported as unconvertible.
MAX_ATTEMPTS = 3
# The class that carries what the model set on its top-level <default>.
MAIN_CLASS = "import_main"

_XML_SUFFIXES = {".xml", ".mjcf"}
_MESH_SUFFIXES = {".stl", ".obj"}
_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg"}
# What the editor's robot insertion accepts directly under <mujoco>.
_KEPT_SECTIONS = {
    "compiler",
    "default",
    "asset",
    "worldbody",
    "actuator",
    "equality",
    "contact",
    "tendon",
    "sensor",
    "custom",
}
# Scene-level sections that are dropped.
_DROPPED_SECTIONS = {"option", "size", "visual", "statistic", "keyframe", "extension"}
_CUBE_FACE_ATTRIBUTES = ("fileright", "fileleft", "fileup", "filedown", "filefront", "fileback")
_FILE_ATTRIBUTES = ("file", *_CUBE_FACE_ATTRIBUTES)
_DIRECTORY_ATTRIBUTES = ("meshdir", "texturedir", "assetdir")
# Children of these sections take a class; None means every child does.
_CLASSED: dict[str, set[str] | None] = {
    "asset": {"mesh", "material"},
    "contact": {"pair"},
    "actuator": None,
    "tendon": None,
    "equality": None,
}
_PLUGIN_TAGS = {"plugin", "instance"}
_UNSUPPORTED_TAGS = {"hfield", "skin", "flex", "flexcomp", "composite", "deformable"}
_WORLD_FIXTURES = {"geom", "site", "camera"}
_FLOOR_TYPES = {"plane", "hfield"}


@dataclass
class _Document:
    path: Path
    root: ET.Element
    includes: list[Path] = field(default_factory=list)

    @property
    def has_bodies(self) -> bool:
        worldbody = self.root.find("worldbody")
        if worldbody is None:
            return False
        return any(
            child.tag in {"body", "frame", "replicate", "attach", "include"} for child in worldbody
        )


def _absolute_path(value: str) -> bool:
    if not value:
        return False
    path = PurePosixPath(value.replace("\\", "/"))
    return path.is_absolute() or re.match(r"^[A-Za-z]:", value) is not None


def _check_references(document: _Document, root: Path) -> None:
    """Rejects any file or directory attribute that is an absolute path.

    Relative paths may climb with ``..`` inside the upload; where each one lands is checked when
    the file is read (includes below, meshes and textures in ``_locate``).
    """
    for element in document.root.iter():
        for attribute in (*_FILE_ATTRIBUTES, *_DIRECTORY_ATTRIBUTES):
            value = element.get(attribute)
            if value is not None and _absolute_path(value):
                relative = document.path.relative_to(root)
                raise RobotImportError(
                    f'{relative} refers to "{value}", which is outside the uploaded folder.'
                )


def _load_documents(root: Path) -> list[_Document]:
    """Every ``<mujoco>`` file of the upload, with the files it includes."""
    documents: list[_Document] = []
    for path in sorted(root.rglob("*")):
        if path.suffix.lower() not in _XML_SUFFIXES or not path.is_file() or path.is_symlink():
            continue
        if path.stat().st_size > MAX_XML_BYTES:
            raise RobotImportError(f"{path.relative_to(root)} is larger than 32 MB.")
        try:
            tree_root = parse_xml(path.read_bytes())
        except ET.ParseError:
            continue
        if tree_root.tag != "mujoco":
            continue
        document = _Document(path.resolve(), tree_root)
        _check_references(document, root)
        for include in tree_root.iter("include"):
            target = include.get("file")
            if not target:
                continue
            included = (path.parent / target).resolve()
            try:
                included.relative_to(root)
            except ValueError as error:
                raise RobotImportError(
                    f'{path.relative_to(root)} includes "{target}", which is outside the uploaded folder.'
                ) from error
            document.includes.append(included)
        documents.append(document)
    return documents


def _scene_like(stem: str) -> bool:
    lowered = stem.lower()
    return lowered.startswith("scene") or "mjx" in lowered or "mjlab" in lowered


def _rank(documents: list[_Document], root: Path) -> list[Path]:
    """Robot files, best first.

    A robot file has bodies in its worldbody. The one a ``scene*.xml`` includes is the model
    itself; scenes, MJX variants and files only included by others come last.
    """
    included_by_scene = {
        target
        for document in documents
        if document.path.stem.lower().startswith("scene")
        for target in document.includes
    }
    included_by_main_scene = {
        target
        for document in documents
        if document.path.stem.lower() == "scene"
        for target in document.includes
    }
    included = {target for document in documents for target in document.includes}
    by_path = {document.path: document for document in documents}

    def key(document: _Document):
        return (
            _scene_like(document.path.stem),
            document.path not in included_by_main_scene,
            document.path not in included_by_scene,
            # The file that pulls in the most others is the whole model, not a part of it.
            -len(_closure(document.path, by_path)),
            document.path not in included,
            len(document.path.relative_to(root).parts),
            str(document.path),
        )

    return [document.path for document in sorted((d for d in documents if d.has_bodies), key=key)]


def _closure(path: Path, documents: dict[Path, _Document]) -> set[Path]:
    seen: set[Path] = set()
    stack = [path]
    while stack:
        current = stack.pop()
        if current in seen or current not in documents:
            continue
        seen.add(current)
        stack.extend(documents[current].includes)
    return seen


def _no_robot_error(root: Path, documents: list[_Document]) -> RobotImportError:
    if any(path.suffix.lower() == ".urdf" for path in root.rglob("*")):
        return RobotImportError("URDF robots cannot be imported yet; choose an MJCF (.xml) robot.")
    if documents:
        return RobotImportError("The MJCF files have no bodies, so there is no robot to import.")
    return RobotImportError("No MJCF file (.xml with a <mujoco> root) was found in the upload.")


def _alternatives(
    ranked: list[Path], chosen: Path, documents: list[_Document], root: Path
) -> list[str]:
    used = _closure(chosen, {document.path: document for document in documents})
    return [
        str(path.relative_to(root))
        for path in ranked
        if path != chosen and path not in used and not _scene_like(path.stem)
    ][:MAX_ALTERNATIVES]


def find_entry(root: Path) -> tuple[Path, list[str]]:
    """The robot file of an upload and the relative paths of other robot files it holds."""
    root = root.resolve()
    documents = _load_documents(root)
    ranked = _rank(documents, root)
    if not ranked:
        raise _no_robot_error(root, documents)
    return ranked[0], _alternatives(ranked, ranked[0], documents, root)


def _import_mujoco():
    try:
        import mujoco
    except ImportError as error:  # pragma: no cover - depends on the optional extra
        raise RobotImportError("MuJoCo is not installed (uv sync --extra usd).") from error
    return mujoco


def _first_line(error: Exception) -> str:
    lines = [line.strip() for line in str(error).splitlines() if line.strip()]
    return lines[0] if lines else error.__class__.__name__


def _flat_name(prefix: str, source: Path, taken: set[str], suffix: str | None = None) -> str:
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", source.stem).strip("_")[:60] or "file"
    extension = suffix or source.suffix.lower()
    name, index = f"{prefix}{stem}{extension}", 2
    while name in taken:
        name, index = f"{prefix}{stem}_{index}{extension}", index + 1
    taken.add(name)
    return name


def _locate(base: Path, value: str, root: Path, kind: str) -> Path:
    path = (base / value).resolve()
    try:
        path.relative_to(root)
    except ValueError as error:
        raise RobotImportError(f'The {kind} file "{value}" is outside the uploaded folder.') from error
    if not path.is_file() or path.is_symlink():
        raise RobotImportError(f'The {kind} file "{value}" was not uploaded.')
    return path


def _hoist_defaults(document: ET.Element) -> None:
    """Moves what the model set on its top-level <default> into the class MAIN_CLASS."""
    default = document.find("default")
    if default is None or all(child.tag == "default" for child in default):
        return
    main = ET.Element("default", {"class": MAIN_CLASS})
    for child in list(default):
        default.remove(child)
        main.append(child)
    default.append(main)
    worldbody = document.find("worldbody")
    if worldbody is not None:
        for body in worldbody:
            if body.tag == "body" and body.get("childclass") is None:
                body.set("childclass", MAIN_CLASS)
    for section, tags in _CLASSED.items():
        container = document.find(section)
        if container is None:
            continue
        for child in container:
            if (tags is None or child.tag in tags) and child.get("class") is None:
                child.set("class", MAIN_CLASS)


def _unique(names: set[str], base: str) -> str:
    name, index = base, 2
    while name in names:
        name, index = f"{base}_{index}", index + 1
    return name


def _has_free_joint(body: ET.Element) -> bool:
    return any(
        child.tag == "freejoint" or (child.tag == "joint" and child.get("type") == "free")
        for child in body
    )


def _has_joint(body: ET.Element) -> bool:
    return any(True for _ in body.iter("joint")) or any(True for _ in body.iter("freejoint"))


_JOINT_ANGLES = ("range", "ref", "springref")
# Attributes whose value names another element; the editor renames them when it inserts a robot.
_REFERENCE_ATTRIBUTES = {
    "actuator",
    "body",
    "body1",
    "body2",
    "camera",
    "geom",
    "geom1",
    "geom2",
    "joint",
    "joint1",
    "joint2",
    "jointinparent",
    "material",
    "mesh",
    "site",
    "site1",
    "site2",
    "cranksite",
    "slidersite",
    "refsite",
    "target",
    "tendon",
    "texture",
    "objname",
    "refname",
    "sidesite",
}


def _names_in(element: ET.Element) -> set[str]:
    return {name for item in element.iter() if (name := item.get("name"))}


def _drop_orphans(document: ET.Element, removed: set[str], warnings: list[str]) -> None:
    """Removes sensors, contact pairs and equalities that refer to world content that was removed."""
    if not removed:
        return
    dropped = 0
    for section in ("sensor", "contact", "equality"):
        container = document.find(section)
        if container is None:
            continue
        for child in list(container):
            if any(
                child.get(attribute) in removed
                for attribute in _REFERENCE_ATTRIBUTES
                if child.get(attribute) is not None
            ):
                container.remove(child)
                dropped += 1
    if dropped:
        warnings.append(f"Removed {dropped} sensors or constraints that referred to removed world content.")


def _drop_dangling_defaults(document: ET.Element) -> None:
    """Removes default-class references to names the model does not define.

    Models assembled with ``<attach prefix=...>`` keep unprefixed names in their classes. No element
    resolves them (MuJoCo would have failed), but the editor cannot rename what does not exist.
    """
    names = {element.get("name") for element in document.iter() if element.get("name")}
    for default in document.iter("default"):
        for element in default.iter():
            for attribute in list(element.attrib):
                if attribute in _REFERENCE_ATTRIBUTES and element.get(attribute) not in names:
                    del element.attrib[attribute]


def _pin_slide_attributes(document: ET.Element, model) -> None:
    """Writes the range, ref and springref of slide joints on the joints themselves.

    The editor converts angle units in text, per element, and cannot tell which joints a default
    class applies to. Slide joints hold lengths, so a class value they inherit would be converted
    as if it were an angle; an attribute on the joint itself is left alone.
    """
    parents: dict[str | None, str | None] = {}
    joint_defaults: dict[str | None, ET.Element | None] = {}

    def collect(default: ET.Element, name: str | None, parent: str | None) -> None:
        parents[name] = parent
        joint_defaults[name] = default.find("joint")
        for child in default.findall("default"):
            collect(child, child.get("class"), name)

    top = document.find("default")
    if top is None:
        return
    collect(top, None, None)

    def inherited(name: str | None, attribute: str) -> bool:
        while True:
            joint = joint_defaults.get(name)
            if joint is not None and joint.get(attribute) is not None:
                return True
            if name is None:
                return False
            name = parents[name]

    def inherited_type(name: str | None) -> str:
        while True:
            joint = joint_defaults.get(name)
            if joint is not None and joint.get("type") is not None:
                return joint.get("type") or "hinge"
            if name is None:
                return "hinge"
            name = parents[name]

    joints: list[tuple[ET.Element, str | None]] = []

    def walk(body: ET.Element, childclass: str | None) -> None:
        childclass = body.get("childclass") or childclass
        for child in body:
            if child.tag in {"joint", "freejoint"}:
                joints.append((child, child.get("class") or childclass))
            elif child.tag == "body":
                walk(child, childclass)

    worldbody = document.find("worldbody")
    if worldbody is None:
        return
    for body in worldbody.findall("body"):
        walk(body, None)
    if len(joints) != model.njnt:
        raise RobotImportError("The joints of the converted robot do not match the uploaded one.")
    for index, (joint, name) in enumerate(joints):
        if joint.get("name") and joint.get("name") != model.joint(index).name:
            raise RobotImportError("The joints of the converted robot do not match the uploaded one.")
        if (joint.get("type") or inherited_type(name)) != "slide":
            continue
        joint.set("type", "slide")
        address = int(model.jnt_qposadr[index])
        values = {
            "range": model.jnt_range[index],
            "ref": [model.qpos0[address]],
            "springref": [model.qpos_spring[address]],
        }
        for attribute in _JOINT_ANGLES:
            if joint.get(attribute) is None and inherited(name, attribute):
                joint.set(attribute, " ".join(f"{float(v):.9g}" for v in values[attribute]))


def _counts(model) -> dict[str, int]:
    return {
        "njnt": int(model.njnt),
        "nu": int(model.nu),
        "ntendon": int(model.ntendon),
        "neq": int(model.neq),
        "nmesh": int(model.nmesh),
    }


def _convert_assets(
    document: ET.Element,
    *,
    mesh_base: Path,
    texture_base: Path,
    root: Path,
    prefix: str,
    warnings: list[str],
) -> tuple[dict[str, bytes], int, int]:
    """Copies the meshes and textures to flat names and points the XML at them."""
    files: dict[str, bytes] = {}
    taken: set[str] = set()
    meshes = textures = 0
    asset = document.find("asset")
    if asset is None:
        return files, meshes, textures
    removed: set[str] = set()
    for element in list(asset):
        if element.tag == "mesh":
            value = element.get("file")
            if not value:
                raise RobotImportError(
                    f'The mesh "{element.get("name", "?")}" has no file; '
                    "meshes built from vertices are not supported."
                )
            source = _locate(mesh_base, value, root, "mesh")
            if source.suffix.lower() not in _MESH_SUFFIXES:
                raise RobotImportError(f'The mesh "{value}" is not an STL or OBJ file.')
            flat = _flat_name(prefix, source, taken)
            files[flat] = source.read_bytes()
            element.set("file", flat)
            element.attrib.pop("content_type", None)
            meshes += 1
        elif element.tag == "texture":
            name = element.get("name") or ""
            if element.get("type") == "skybox" or any(element.get(a) for a in _CUBE_FACE_ATTRIBUTES):
                asset.remove(element)
                removed.add(name)
                continue
            value = element.get("file")
            if not value:
                continue
            source = _locate(texture_base, value, root, "texture")
            if source.suffix.lower() not in _IMAGE_SUFFIXES:
                asset.remove(element)
                removed.add(name)
                warnings.append(f'The texture "{value}" is not a PNG or JPEG and was skipped.')
                continue
            suffix = ".jpg" if source.suffix.lower() == ".jpeg" else source.suffix.lower()
            flat = _flat_name(prefix, source, taken, suffix)
            files[flat] = source.read_bytes()
            element.set("file", flat)
            textures += 1
        elif element.tag != "material":
            raise RobotImportError(f"The <{element.tag}> asset is not supported in imported robots.")
    if removed:
        for material in asset.iter("material"):
            if material.get("texture") in removed:
                del material.attrib["texture"]
    return files, meshes, textures


def _strip_scene_content(document: ET.Element, warnings: list[str]) -> None:
    """Removes the sections that belong to a scene, not a robot."""
    for section in list(document):
        if section.tag in _DROPPED_SECTIONS:
            document.remove(section)
            if section.tag == "option" and section.attrib:
                values = ", ".join(f"{key}={value}" for key, value in section.attrib.items())
                warnings.append(
                    f"Solver options ({values}) are set by the scene, not the robot, so they are not applied."
                )
            elif section.tag == "keyframe":
                keys = [key.get("name") or "unnamed" for key in section]
                warnings.append(f"Keyframes are not imported ({', '.join(keys[:5])}).")
        elif section.tag not in _KEPT_SECTIONS:
            raise RobotImportError(f"The <{section.tag}> section is not supported in imported robots.")


def convert_mjcf_robot(
    entry: Path, *, root: Path, mesh_prefix: str = "", name: str | None = None
) -> RobotImport:
    """Converts the MJCF model at ``entry`` (inside ``root``) into a robot ready for insertion."""
    mujoco = _import_mujoco()
    root = root.resolve()
    entry = entry.resolve()
    try:
        relative_entry = str(entry.relative_to(root))
    except ValueError as error:
        raise RobotImportError("The robot file is outside the uploaded folder.") from error
    try:
        spec = mujoco.MjSpec.from_file(str(entry))
        original = spec.compile()
        document = parse_xml(spec.to_xml())
    except Exception as error:  # noqa: BLE001 - MuJoCo raises several unrelated exception types
        raise RobotImportError(
            f"MuJoCo could not load {relative_entry}: {_first_line(error)}"
        ) from error

    tags = {element.tag for element in document.iter()}
    if tags & _PLUGIN_TAGS:
        raise RobotImportError("MuJoCo plugins are not supported in imported robots.")
    unsupported = sorted(tags & _UNSUPPORTED_TAGS)
    if unsupported:
        raise RobotImportError(
            "These MJCF features are not supported in imported robots: " + ", ".join(unsupported) + "."
        )

    warnings: list[str] = []
    _strip_scene_content(document, warnings)
    worldbody = document.find("worldbody")
    if worldbody is None:
        raise RobotImportError("The robot has no <worldbody>.")

    compiler = document.find("compiler")
    angle = compiler.get("angle", "degree") if compiler is not None else "degree"
    if compiler is None:
        compiler = ET.Element("compiler")
        document.insert(0, compiler)
    compiler.attrib.clear()
    compiler.set("angle", angle)

    # User data needs the <size> section that is dropped, and only task code reads it.
    removed_user = 0
    for element in document.iter():
        if element.attrib.pop("user", None) is not None:
            removed_user += 1
    if removed_user:
        warnings.append(f"Removed user data from {removed_user} elements.")

    model_dir = Path(spec.modelfiledir or entry.parent)
    files, mesh_count, texture_count = _convert_assets(
        document,
        mesh_base=model_dir / (spec.meshdir or ""),
        texture_base=model_dir / (spec.texturedir or ""),
        root=root,
        prefix=mesh_prefix,
        warnings=warnings,
    )

    fixtures: list[ET.Element] = []
    removed_names: set[str] = set()
    lights = floors = 0
    for child in list(worldbody):
        if child.tag == "body":
            continue
        worldbody.remove(child)
        if child.tag == "light":
            lights += 1
            removed_names.update(_names_in(child))
        elif child.tag == "geom" and child.get("type") in _FLOOR_TYPES:
            floors += 1
            removed_names.update(_names_in(child))
        elif child.tag in _WORLD_FIXTURES:
            fixtures.append(child)
        else:
            raise RobotImportError(f"<{child.tag}> directly in the <worldbody> is not supported.")
    if lights or floors:
        parts = [
            f"{count} {label}"
            for count, label in ((lights, "lights"), (floors, "floor planes"))
            if count
        ]
        warnings.append(f"Removed {' and '.join(parts)}: the scene provides its own.")
    roots = [child for child in worldbody if child.tag == "body"]
    free_roots = [body for body in roots if _has_free_joint(body)]
    if free_roots:
        # A free body must stay at the top level, so nothing can share the robot's wrapper.
        extras = [body for body in roots if body not in free_roots]
        if len(free_roots) > 1 or any(_has_joint(body) for body in extras):
            raise RobotImportError(
                "A free-floating body together with other bodies in the worldbody is not supported."
            )
        for body in extras:
            worldbody.remove(body)
            removed_names.update(_names_in(body))
        if extras:
            warnings.append(
                f"Removed {len(extras)} static world bodies (an environment, not part of the robot)."
            )
    free_root = bool(free_roots)
    if fixtures and free_root:
        for fixture in fixtures:
            removed_names.update(_names_in(fixture))
        warnings.append(
            f"Removed {len(fixtures)} world-level geoms, sites or cameras that cannot stay "
            "behind when the robot moves."
        )
    elif fixtures:
        names = {element.get("name") for element in document.iter() if element.get("name")}
        holder = ET.Element("body", {"name": _unique(names, "fixtures")})
        holder.extend(fixtures)
        worldbody.append(holder)

    _drop_orphans(document, removed_names, warnings)
    _drop_dangling_defaults(document)
    _pin_slide_attributes(document, original)
    _hoist_defaults(document)

    unnamed = sum(
        1
        for joint in worldbody.iter("joint")
        if joint.get("name") is None and joint.get("type") != "free"
    )
    if unnamed:
        warnings.append(f"{unnamed} joints have no name and cannot be addressed by name.")

    ET.indent(document, space="  ")
    mjcf = ET.tostring(document, encoding="unicode") + "\n"

    robot_name = name or (getattr(spec, "modelname", "") or entry.stem).strip() or entry.stem
    info = {
        "name": robot_name,
        "entry": relative_entry,
        "format": "mjcf",
        "bodies": sum(1 for _ in worldbody.iter("body")),
        "joints": int(original.njnt),
        "actuators": int(original.nu),
        "floatingBase": bool((original.jnt_type == mujoco.mjtJoint.mjJNT_FREE).any()),
        "meshFiles": mesh_count,
        "textureFiles": texture_count,
        "warnings": sorted(set(warnings)),
    }
    result = RobotImport(name=robot_name, mjcf=mjcf, meshes=files, info=info)
    _check_conversion(result, _counts(original))
    return result


def _check_conversion(result: RobotImport, original: dict[str, int]) -> None:
    """Fails when MuJoCo reads the converted robot differently from the uploaded one."""
    mujoco = _import_mujoco()
    try:
        model = mujoco.MjModel.from_xml_string(result.mjcf, result.meshes)
    except Exception as error:  # noqa: BLE001
        raise RobotImportError(
            f"MuJoCo could not compile the converted robot: {_first_line(error)}"
        ) from error
    found = _counts(model)
    changed = [key for key, value in original.items() if found[key] != value]
    if changed:
        raise RobotImportError(
            "The converted robot differs from the uploaded one in: " + ", ".join(changed) + "."
        )


def convert_upload(
    root: Path, *, entry: str | None = None, mesh_prefix: str = "", name: str | None = None
) -> RobotImport:
    """Converts the robot file ``entry``, or the best robot file of the upload when it is None."""
    root = root.resolve()
    documents = _load_documents(root)
    if entry:
        chosen = (root / entry).resolve()
        if chosen not in {document.path for document in documents}:
            raise RobotImportError(f'"{entry}" is not an MJCF file of the upload.')
        attempts = [chosen]
    else:
        attempts = _rank(documents, root)
        if not attempts:
            raise _no_robot_error(root, documents)
    first_error: RobotImportError | None = None
    for path in attempts[:MAX_ATTEMPTS]:
        try:
            result = convert_mjcf_robot(path, root=root, mesh_prefix=mesh_prefix, name=name)
        except RobotImportError as error:
            first_error = first_error or error
            continue
        others = _alternatives(attempts, path, documents, root)
        result.info["alternatives"] = others
        if others:
            result.info["warnings"] = sorted(
                {
                    *result.info["warnings"],
                    f"Imported {result.info['entry']}; other robot files: {', '.join(others)}.",
                }
            )
        return result
    raise first_error or RobotImportError("No robot could be imported.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Convert an MJCF robot folder to robot MJCF.")
    parser.add_argument("input", help="Folder containing the MJCF robot (searched for its robot file)")
    parser.add_argument(
        "output", help="Folder to write robot.xml, the meshes and textures, and robot.json"
    )
    parser.add_argument("--entry", help="Robot XML file relative to the input folder")
    parser.add_argument("--mesh-prefix", default="", help="Prefix for every mesh and texture file name")
    parser.add_argument("--name", help="Robot model name")
    args = parser.parse_args(argv)
    try:
        result = convert_upload(
            Path(args.input), entry=args.entry, mesh_prefix=args.mesh_prefix, name=args.name
        )
    except RobotImportError as error:
        print(f"robot-import: {error}", file=sys.stderr)
        return 2
    write_result(result, Path(args.output))
    print(json.dumps(result.info))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
