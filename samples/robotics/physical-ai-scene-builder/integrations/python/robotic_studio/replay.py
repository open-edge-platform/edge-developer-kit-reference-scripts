# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Replay LeRobot recordings on a scene in native MuJoCo and calibrate its physics (real-to-sim).

Each subcommand prints one JSON line on stdout; errors go to stderr with exit code 1.

    replay BUNDLE DATASET OUT --config JSON      drive the scene's robots with recorded episodes
    calibrate BUNDLE DATASET OUT --config JSON   tune robot or contact parameters to match them

BUNDLE is a .mujoco-scene archive, DATASET an extracted LeRobot v3 dataset root. Per-episode
trajectories (sim and recorded joints, object poses) are written to OUT for the editor to show.
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from robotic_studio import dataset_import

UNITS = ("so101-normalized", "degrees", "radians")
MAX_EPISODES = 20
MAX_EPISODE_SECONDS = 600.0
MAX_EVALUATIONS = 400
MAX_TRAJECTORY_SAMPLES = 2000
MAX_CONTACT_EVENTS = 50
# Coordinate search tries these multiples of a parameter's current value, coarse first.
SEARCH_FACTORS = ((0.5, 2.0), (0.7, 1.4), (0.85, 1.18))
# A step is kept only when it lowers the score by this fraction: smaller gains are noise.
MIN_RELATIVE_GAIN = 0.01
# A tuned value this far from where it started is reported, since physics rarely needs it.
FAR_FACTOR = 2.0
PARAMETER_FIELDS = {
    "joint": ("damping", "armature", "frictionloss"),
    "actuator": ("kp", "kv"),
    "geom": ("friction",),
    "body": ("mass",),
}


class ReplayError(ValueError):
    pass


# ---------------------------------------------------------------------------------------------
# Scene joints and the recorded-name mapping (mirrors apps/web/lib/mcp/homePose.ts)


@dataclass
class SceneJoint:
    index: int
    name: str
    hinge: bool
    limited: bool
    low: float
    high: float
    qpos: int
    dof: int


@dataclass
class Column:
    """One recorded value (a column of observation.state or action) driving one scene joint."""

    key: str
    column: int
    joint: SceneJoint
    scale: float
    offset: float
    unit: str

    def to_scene(self, value: float) -> float:
        value = value * self.scale + self.offset
        joint = self.joint
        gripper = _is_gripper(joint.name)
        if self.unit == "so101-normalized" or (self.unit == "degrees" and gripper):
            if not joint.limited:
                raise ReplayError(f"Joint '{joint.name}' has no range, so a normalized value cannot be mapped.")
            low = 0.0 if gripper else -100.0
            return joint.low + (value - low) / (100.0 - low) * (joint.high - joint.low)
        if self.unit == "degrees" and joint.hinge:
            return math.radians(value)
        return value


def _is_gripper(name: str) -> bool:
    lower = name.lower()
    return lower == "gripper" or lower.endswith("__gripper")


def scene_joints(model: Any) -> list[SceneJoint]:
    import mujoco

    joints = []
    for index in range(model.njnt):
        kind = int(model.jnt_type[index])
        if kind not in (int(mujoco.mjtJoint.mjJNT_HINGE), int(mujoco.mjtJoint.mjJNT_SLIDE)):
            continue
        name = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_JOINT, index) or ""
        if not name:
            continue
        low, high = (float(value) for value in model.jnt_range[index])
        joints.append(
            SceneJoint(
                index=index,
                name=name,
                hinge=kind == int(mujoco.mjtJoint.mjJNT_HINGE),
                limited=bool(model.jnt_limited[index]) and low < high,
                low=low,
                high=high,
                qpos=int(model.jnt_qposadr[index]),
                dof=int(model.jnt_dofadr[index]),
            )
        )
    return joints


def _bare(key: str) -> str:
    return re.sub(r"\.pos$", "", key)


def _match(joints: list[SceneJoint], key: str) -> SceneJoint:
    bare = _bare(key)
    for joint in joints:
        if joint.name == bare:
            return joint
    namespaced = [joint for joint in joints if joint.name.endswith(f"__{bare}")]
    if len(namespaced) == 1:
        return namespaced[0]
    if namespaced:
        raise ReplayError(f"'{key}' matches {', '.join(j.name for j in namespaced)}; use mapping.joints.")
    raise ReplayError(f"'{key}' is not a joint in the scene.")


def _mapped(joints: list[SceneJoint], key: str, mapping: dict[str, Any]) -> SceneJoint:
    bare = _bare(key)
    explicit = (mapping.get("joints") or {}).get(key) or (mapping.get("joints") or {}).get(bare)
    if explicit:
        for joint in joints:
            if joint.name == explicit:
                return joint
        raise ReplayError(f"Mapped joint '{explicit}' (for '{key}') is not in the scene.")
    prefixes = mapping.get("prefixes") or {}
    matching = sorted((prefix for prefix in prefixes if bare.startswith(prefix)), key=len, reverse=True)
    if matching:
        return _match(joints, prefixes[matching[0]] + bare[len(matching[0]) :])
    return _match(joints, bare)


def resolve_columns(
    joints: list[SceneJoint], names: list[str], unit: str, mapping: dict[str, Any]
) -> tuple[list[Column], list[str]]:
    columns: list[Column] = []
    unmatched: list[str] = []
    used: set[str] = set()
    for index, key in enumerate(names):
        try:
            joint = _mapped(joints, key, mapping)
        except ReplayError:
            unmatched.append(key)
            continue
        if joint.name in used:
            raise ReplayError(f"Joint '{joint.name}' is driven by two recorded names; fix the mapping.")
        used.add(joint.name)
        transforms = mapping.get("transforms") or {}
        transform = transforms.get(key) or transforms.get(_bare(key)) or {}
        columns.append(
            Column(
                key=key,
                column=index,
                joint=joint,
                scale=float(transform.get("scale", 1.0)),
                offset=float(transform.get("offset", 0.0)),
                unit=unit,
            )
        )
    return columns, unmatched


# ---------------------------------------------------------------------------------------------
# Physics parameters


def _name_id(model: Any, kind: str, name: str) -> int:
    import mujoco

    objects = {
        "joint": mujoco.mjtObj.mjOBJ_JOINT,
        "actuator": mujoco.mjtObj.mjOBJ_ACTUATOR,
        "geom": mujoco.mjtObj.mjOBJ_GEOM,
        "body": mujoco.mjtObj.mjOBJ_BODY,
    }
    index = mujoco.mj_name2id(model, objects[kind], name)
    if index < 0:
        raise ReplayError(f"No {kind} named '{name}' in the scene.")
    return int(index)


def _is_position_servo(model: Any, actuator: int) -> bool:
    import mujoco

    return (
        int(model.actuator_biastype[actuator]) == int(mujoco.mjtBias.mjBIAS_AFFINE)
        and int(model.actuator_gaintype[actuator]) == int(mujoco.mjtGain.mjGAIN_FIXED)
        and float(model.actuator_biasprm[actuator, 1]) != 0.0
    )


def read_parameter(model: Any, parameter: dict[str, Any]) -> float:
    kind, name, field_name = parameter["target"], parameter["name"], parameter["field"]
    index = _name_id(model, kind, name)
    if kind == "joint":
        dof = int(model.jnt_dofadr[index])
        return float(getattr(model, f"dof_{field_name}")[dof])
    if kind == "actuator":
        if not _is_position_servo(model, index):
            raise ReplayError(f"Actuator '{name}' is not a position servo; only kp and kv of those are tuned.")
        return float(model.actuator_gainprm[index, 0] if field_name == "kp" else -model.actuator_biasprm[index, 2])
    if kind == "geom":
        return float(model.geom_friction[index, 0])
    return float(model.body_mass[index])


def write_parameter(model: Any, parameter: dict[str, Any], value: float) -> None:
    kind, name, field_name = parameter["target"], parameter["name"], parameter["field"]
    if not math.isfinite(value) or value < 0:
        raise ReplayError(f"{kind} '{name}' {field_name} must be a finite non-negative number.")
    index = _name_id(model, kind, name)
    if kind == "joint":
        getattr(model, f"dof_{field_name}")[int(model.jnt_dofadr[index])] = value
    elif kind == "actuator":
        if not _is_position_servo(model, index):
            raise ReplayError(f"Actuator '{name}' is not a position servo; only kp and kv of those are tuned.")
        if field_name == "kp":
            model.actuator_gainprm[index, 0] = value
            model.actuator_biasprm[index, 1] = -value
        else:
            model.actuator_biasprm[index, 2] = -value
    elif kind == "geom":
        model.geom_friction[index, 0] = value
    else:
        if value <= 0:
            raise ReplayError(f"Body '{name}' mass must be positive.")
        old = float(model.body_mass[index])
        if old > 0:
            model.body_inertia[index] *= value / old
        model.body_mass[index] = value


def check_parameter(parameter: Any) -> dict[str, Any]:
    if not isinstance(parameter, dict):
        raise ReplayError("Each parameter must be an object with target, name, and field.")
    target, name, field_name = parameter.get("target"), parameter.get("name"), parameter.get("field")
    if target not in PARAMETER_FIELDS or field_name not in PARAMETER_FIELDS[target]:
        raise ReplayError(f"Unsupported parameter {target}.{field_name}.")
    if not isinstance(name, str) or not name:
        raise ReplayError("Each parameter needs a name.")
    result = {"target": target, "name": name, "field": field_name}
    if "value" in parameter:
        result["value"] = float(parameter["value"])
    return result


def body_inertial(model: Any, name: str) -> dict[str, Any]:
    """The compiled inertial of a body, so the editor can write it as an explicit <inertial>."""
    index = _name_id(model, "body", name)
    return {
        "pos": [round(float(v), 6) for v in model.body_ipos[index]],
        "quat": [round(float(v), 6) for v in model.body_iquat[index]],
        "mass": round(float(model.body_mass[index]), 6),
        "diaginertia": [float(f"{float(v):.6g}") for v in model.body_inertia[index]],
    }


# ---------------------------------------------------------------------------------------------
# Success predicates (mirrors apps/web/lib/mcp/rollout.ts)


def _frame(model: Any, data: Any, name: str) -> tuple[int, Any, Any]:
    import mujoco

    body = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, name)
    if body >= 0:
        return int(body), (lambda: data.xpos[body].copy()), (lambda: data.xmat[body].reshape(3, 3).copy())
    site = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SITE, name)
    if site >= 0:
        return (
            int(model.site_bodyid[site]),
            (lambda: data.site_xpos[site].copy()),
            (lambda: data.site_xmat[site].reshape(3, 3).copy()),
        )
    raise ReplayError(f"'{name}' is not a body or site in the scene.")


def _subtree(model: Any, root: int) -> set[int]:
    bodies = {root}
    for body in range(root + 1, model.nbody):
        if int(model.body_parentid[body]) in bodies:
            bodies.add(body)
    return bodies


def _in_contact(model: Any, data: Any, a: set[int], b: set[int]) -> bool:
    for index in range(data.ncon):
        contact = data.contact[index]
        first, second = int(model.geom_bodyid[contact.geom1]), int(model.geom_bodyid[contact.geom2])
        if (first in a and second in b) or (first in b and second in a):
            return True
    return False


def _bounds(model: Any, data: Any, bodies: set[int]) -> tuple[np.ndarray, np.ndarray] | None:
    low = np.full(3, np.inf)
    high = np.full(3, -np.inf)
    found = False
    for geom in range(model.ngeom):
        if int(model.geom_bodyid[geom]) not in bodies:
            continue
        if model.geom_contype[geom] == 0 and model.geom_conaffinity[geom] == 0:
            continue
        rotation = data.geom_xmat[geom].reshape(3, 3)
        center = data.geom_xpos[geom] + rotation @ model.geom_aabb[geom, :3]
        half = np.abs(rotation) @ model.geom_aabb[geom, 3:]
        low = np.minimum(low, center - half)
        high = np.maximum(high, center + half)
        found = True
    return (low, high) if found else None


class Predicate:
    def __init__(self, model: Any, data: Any, spec: dict[str, Any]):
        self.spec = spec
        self.model = model
        self.data = data
        self.first_held_at: float | None = None
        kind = spec.get("type")
        if kind not in ("contact", "no_contact", "distance", "inside", "lifted", "aligned"):
            raise ReplayError(f"Unknown success predicate type '{kind}'.")
        self.kind = kind
        self.a_body, self.a_position, self.a_rotation = _frame(model, data, str(spec.get("a", "")))
        if kind != "lifted":
            self.b_body, self.b_position, self.b_rotation = _frame(model, data, str(spec.get("b", "")))
        self.start_z = float(self.a_position()[2])
        if kind in ("contact", "no_contact"):
            self.a_bodies = _subtree(model, self.a_body)
            self.b_bodies = _subtree(model, self.b_body)
        if kind == "inside":
            self.b_bodies = _subtree(model, self.b_body)

    def evaluate(self) -> tuple[bool, float]:
        spec, kind = self.spec, self.kind
        if kind == "lifted":
            gain = float(self.a_position()[2]) - self.start_z
            return gain >= float(spec["height"]), gain
        if kind in ("contact", "no_contact"):
            touching = _in_contact(self.model, self.data, self.a_bodies, self.b_bodies)
            return (touching if kind == "contact" else not touching), float(touching)
        if kind == "distance":
            gap = float(np.linalg.norm(self.a_position() - self.b_position()))
            return gap <= float(spec.get("max", math.inf)) and gap >= float(spec.get("min", 0.0)), gap
        if kind == "inside":
            bounds = _bounds(self.model, self.data, self.b_bodies)
            if bounds is None:
                return False, math.inf
            point = self.a_position()
            depth = float(min(np.min(point - bounds[0]), np.min(bounds[1] - point)))
            return depth >= float(spec.get("margin", 0.0)), depth
        axes = {"x": 0, "y": 1, "z": 2}
        u = self.a_rotation()[:, axes[spec.get("axisA", "z")]]
        v = self.b_rotation()[:, axes[spec.get("axisB", "z")]]
        angle = math.degrees(math.acos(min(1.0, abs(float(u @ v)))))
        return angle <= float(spec.get("toleranceDegrees", 10.0)), angle

    def update(self, time: float) -> None:
        held, _ = self.evaluate()
        if held and self.first_held_at is None:
            self.first_held_at = time

    def result(self) -> dict[str, Any]:
        held, value = self.evaluate()
        return {
            "predicate": self.spec,
            "ok": held,
            "value": round(value, 5) if math.isfinite(value) else None,
            "firstHeldAt": None if self.first_held_at is None else round(self.first_held_at, 3),
        }


# ---------------------------------------------------------------------------------------------
# Replay


@dataclass
class Episode:
    index: int
    fps: float
    timestamps: np.ndarray
    state_names: list[str]
    action_names: list[str]
    state: np.ndarray | None
    action: np.ndarray | None


def load_episode(root: Path, index: int) -> Episode:
    info = dataset_import.read_info(root)
    data = dataset_import.read_trajectory(root, info, dataset_import.episode_row(root, index))
    if not data["state"]:
        raise ReplayError(f"Episode {index} has no observation.state to compare against.")
    episode = Episode(
        index=index,
        fps=float(data["fps"]),
        timestamps=np.asarray(data["timestamps"], dtype=np.float64),
        state_names=list(data["stateNames"]),
        action_names=list(data["actionNames"]),
        state=np.asarray(data["state"], dtype=np.float64),
        action=np.asarray(data["action"], dtype=np.float64) if data["action"] else None,
    )
    if episode.timestamps[-1] - episode.timestamps[0] > MAX_EPISODE_SECONDS:
        raise ReplayError(f"Episode {index} is longer than {MAX_EPISODE_SECONDS:.0f} s.")
    return episode


@dataclass
class ReplayConfig:
    source: str = "action"
    unit: str = "so101-normalized"
    mapping: dict[str, Any] = field(default_factory=dict)
    drive: str = "auto"
    success: list[dict[str, Any]] = field(default_factory=list)
    seconds: float | None = None
    parameters: list[dict[str, Any]] = field(default_factory=list)


def parse_config(raw: dict[str, Any]) -> ReplayConfig:
    if not isinstance(raw, dict):
        raise ReplayError("--config must be a JSON object.")
    config = ReplayConfig(
        source=str(raw.get("source", "action")),
        unit=str(raw.get("unit", "so101-normalized")),
        mapping=raw.get("mapping") or {},
        drive=str(raw.get("drive", "auto")),
        success=list(raw.get("success") or []),
        seconds=float(raw["seconds"]) if raw.get("seconds") is not None else None,
        parameters=[check_parameter(item) for item in raw.get("parameters") or []],
    )
    if config.source not in ("action", "state"):
        raise ReplayError("source must be action or state.")
    if config.unit not in UNITS:
        raise ReplayError(f"unit must be one of {', '.join(UNITS)}.")
    if config.drive not in ("auto", "kinematic"):
        raise ReplayError("drive must be auto or kinematic.")
    if not isinstance(config.mapping, dict):
        raise ReplayError("mapping must be an object.")
    if any(not isinstance(item, dict) for item in config.success):
        raise ReplayError("success must be a list of predicate objects.")
    return config


def _servos(model: Any) -> dict[int, int]:
    """Scene joint index to the position-servo actuator driving it directly."""
    import mujoco

    servos: dict[int, int] = {}
    for actuator in range(model.nu):
        if int(model.actuator_trntype[actuator]) != int(mujoco.mjtTrn.mjTRN_JOINT):
            continue
        if _is_position_servo(model, actuator):
            servos.setdefault(int(model.actuator_trnid[actuator, 0]), actuator)
    return servos


def _free_bodies(model: Any) -> list[int]:
    import mujoco

    return [
        int(model.jnt_bodyid[joint])
        for joint in range(model.njnt)
        if int(model.jnt_type[joint]) == int(mujoco.mjtJoint.mjJNT_FREE)
    ]


def _body_name(model: Any, body: int) -> str:
    import mujoco

    return "world" if body == 0 else (mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, body) or f"body {body}")


def _error_units(joint: SceneJoint, error: float) -> float:
    return math.degrees(error) if joint.hinge else error * 1000.0


def replay_episode(model: Any, episode: Episode, config: ReplayConfig, keep_trajectory: bool) -> dict[str, Any]:
    import mujoco

    joints = scene_joints(model)
    state_columns, state_unmatched = resolve_columns(joints, episode.state_names, config.unit, config.mapping)
    if not state_columns:
        raise ReplayError(
            "No recorded joint matches a scene joint. Scene joints: "
            + ", ".join(joint.name for joint in joints)
            + ". Give mapping.prefixes or mapping.joints."
        )
    if config.source == "action":
        if episode.action is None:
            raise ReplayError(f"Episode {episode.index} has no action; replay with source state.")
        drive_columns, drive_unmatched = resolve_columns(joints, episode.action_names, config.unit, config.mapping)
        drive_values = episode.action
    else:
        drive_columns, drive_unmatched = state_columns, state_unmatched
        drive_values = episode.state

    data = mujoco.MjData(model)
    mujoco.mj_resetData(model, data)
    for column in state_columns:
        data.qpos[column.joint.qpos] = _clamp(column, column.to_scene(float(episode.state[0, column.column])))
    servos = _servos(model) if config.drive == "auto" else {}
    for column in drive_columns:
        actuator = servos.get(column.joint.index)
        if actuator is not None:
            data.ctrl[actuator] = data.qpos[column.joint.qpos]
    mujoco.mj_forward(model, data)

    predicates = [Predicate(model, data, spec) for spec in config.success]
    free = _free_bodies(model)
    free_start = {body: data.xpos[body].copy() for body in free}
    highest = {body: float(data.xpos[body][2]) for body in free}
    contact_seen: dict[tuple[str, str], float] = {}
    times = episode.timestamps - episode.timestamps[0]
    frames = len(times)
    if config.seconds is not None:
        frames = max(2, int(np.searchsorted(times, config.seconds, side="right")))
    errors = np.zeros((frames - 1, len(state_columns)))
    sample_every = max(1, math.ceil((frames - 1) / MAX_TRAJECTORY_SAMPLES))
    trajectory: dict[str, Any] = {"times": [], "sim": [], "recorded": [], "objects": {_body_name(model, b): [] for b in free}}
    timestep = float(model.opt.timestep)
    clamped = 0
    unstable_at: float | None = None
    unstable_joint: str | None = None
    bad_acceleration = int(mujoco.mjtWarning.mjWARN_BADQACC)
    for frame in range(frames - 1):
        targets = []
        for column in drive_columns:
            value = column.to_scene(float(drive_values[frame, column.column]))
            bounded = _clamp(column, value)
            if column.joint.limited and abs(bounded - value) > (column.joint.high - column.joint.low) * 1e-3:
                clamped += 1
            targets.append(bounded)
        steps = max(1, round((times[frame + 1] - times[frame]) / timestep))
        for _ in range(steps):
            for column, target in zip(drive_columns, targets, strict=True):
                actuator = servos.get(column.joint.index)
                if actuator is not None:
                    data.ctrl[actuator] = target
                else:
                    data.qpos[column.joint.qpos] = target
                    data.qvel[column.joint.dof] = 0.0
            mujoco.mj_step(model, data)
            # MuJoCo resets the state after a huge acceleration and carries on, so check its warning.
            if data.warning[bad_acceleration].number:
                break
        if data.warning[bad_acceleration].number or not np.all(np.isfinite(data.qpos)):
            unstable_at = float(times[frame + 1])
            dof = int(data.warning[bad_acceleration].lastinfo)
            if 0 <= dof < model.nv:
                unstable_joint = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_JOINT, int(model.dof_jntid[dof]))
            errors = errors[:frame]
            break
        time = float(times[frame + 1])
        for predicate in predicates:
            predicate.update(time)
        for body in free:
            highest[body] = max(highest[body], float(data.xpos[body][2]))
        for index in range(data.ncon):
            contact = data.contact[index]
            bodies = (int(model.geom_bodyid[contact.geom1]), int(model.geom_bodyid[contact.geom2]))
            roots = {int(model.body_rootid[body]) for body in bodies}
            if not roots.intersection(free) or len(contact_seen) >= MAX_CONTACT_EVENTS:
                continue
            pair = tuple(sorted(_body_name(model, body) for body in bodies))
            contact_seen.setdefault(pair, time)  # type: ignore[arg-type]
        recorded = [_clamp(c, c.to_scene(float(episode.state[frame + 1, c.column]))) for c in state_columns]
        simulated = [float(data.qpos[c.joint.qpos]) for c in state_columns]
        errors[frame] = np.subtract(simulated, recorded)
        if keep_trajectory and frame % sample_every == 0:
            trajectory["times"].append(round(time, 4))
            trajectory["sim"].append([round(v, 5) for v in simulated])
            trajectory["recorded"].append([round(v, 5) for v in recorded])
            for body in free:
                pose = [*data.xpos[body], *data.xquat[body]]
                trajectory["objects"][_body_name(model, body)].append([round(float(v), 5) for v in pose])

    per_joint = []
    for index, column in enumerate(state_columns):
        values = errors[:, index] if len(errors) else np.zeros(1)
        rmse = float(np.sqrt(np.mean(values**2)))
        span = column.joint.high - column.joint.low if column.joint.limited else (math.pi if column.joint.hinge else 0.1)
        per_joint.append(
            {
                "recorded": column.key,
                "joint": column.joint.name,
                "unit": "deg" if column.joint.hinge else "mm",
                "rmse": round(_error_units(column.joint, rmse), 4),
                "max": round(_error_units(column.joint, float(np.max(np.abs(values)))), 4),
                "normalized": rmse / span,
                "driven": "actuator" if column.joint.index in servos else "kinematic",
            }
        )
    hinge = [item["rmse"] for item in per_joint if item["unit"] == "deg"]
    slide = [item["rmse"] for item in per_joint if item["unit"] == "mm"]
    success = [predicate.result() for predicate in predicates]
    result = {
        "episode": episode.index,
        "seconds": round(float(times[frames - 1]), 3),
        "frames": frames,
        "source": config.source,
        "stable": unstable_at is None,
        "unstableAt": unstable_at,
        "unstableJoint": unstable_joint,
        "tracking": {
            "meanRmseDeg": round(float(np.mean(hinge)), 4) if hinge else None,
            "meanRmseMm": round(float(np.mean(slide)), 4) if slide else None,
            "normalized": float(np.mean([item["normalized"] for item in per_joint])),
            "joints": per_joint,
        },
        "success": {"ok": bool(success) and all(item["ok"] for item in success), "predicates": success}
        if success
        else None,
        "objects": [
            {
                "name": _body_name(model, body),
                "start": [round(float(v), 4) for v in free_start[body]],
                "end": [round(float(v), 4) for v in data.xpos[body]],
                "moved": round(float(np.linalg.norm(data.xpos[body] - free_start[body])), 4),
                "maxLift": round(highest[body] - float(free_start[body][2]), 4),
            }
            for body in free
        ],
        "contacts": [{"bodies": list(pair), "firstAt": round(time, 3)} for pair, time in contact_seen.items()],
        "clampedTargets": clamped,
        "unmatched": sorted(set(state_unmatched) | set(drive_unmatched)),
    }
    for item in per_joint:
        item["normalized"] = round(item["normalized"], 5)
    result["tracking"]["normalized"] = round(result["tracking"]["normalized"], 5)
    if keep_trajectory:
        trajectory["joints"] = [column.joint.name for column in state_columns]
        trajectory["units"] = ["rad" if column.joint.hinge else "m" for column in state_columns]
        result["trajectory"] = trajectory
    return result


def _clamp(column: Column, value: float) -> float:
    joint = column.joint
    return min(joint.high, max(joint.low, value)) if joint.limited else value


def load_model(bundle_path: Path) -> tuple[Any, Any]:
    import mujoco

    from robotic_studio.generation.scene_bundle import SceneBundleError, SceneBundleLoader

    try:
        bundle = SceneBundleLoader().load(bundle_path)
    except SceneBundleError as error:
        raise ReplayError(f"The scene bundle could not be read: {error}") from error
    try:
        model = mujoco.MjModel.from_xml_path(str(bundle.scene_path))
    except ValueError as error:
        bundle.close()
        raise ReplayError(f"MuJoCo rejected the scene: {error}") from error
    return model, bundle


def _episodes(raw: Any, key: str) -> list[int]:
    values = raw.get(key) or []
    if not isinstance(values, list) or not all(isinstance(v, int) and v >= 0 for v in values):
        raise ReplayError(f"{key} must be a list of episode indexes.")
    if len(values) > MAX_EPISODES:
        raise ReplayError(f"At most {MAX_EPISODES} episodes per run.")
    return list(dict.fromkeys(values))


def _write_trajectory(output: Path, result: dict[str, Any]) -> None:
    trajectory = result.pop("trajectory", None)
    if trajectory is not None:
        output.mkdir(parents=True, exist_ok=True)
        (output / f"episode-{result['episode']}.json").write_text(json.dumps(trajectory, separators=(",", ":")))


def run_replay(bundle_path: Path, dataset_root: Path, output: Path, raw: dict[str, Any]) -> dict[str, Any]:
    config = parse_config(raw)
    episodes = _episodes(raw, "episodes")
    if not episodes:
        raise ReplayError("Give at least one episode.")
    model, bundle = load_model(bundle_path)
    try:
        for parameter in config.parameters:
            if "value" in parameter:
                write_parameter(model, parameter, parameter["value"])
        results = []
        for index in episodes:
            result = replay_episode(model, load_episode(dataset_root, index), config, keep_trajectory=True)
            _write_trajectory(output, result)
            results.append(result)
    finally:
        bundle.close()
    return {"episodes": results, "summary": summarize(results)}


def summarize(results: list[dict[str, Any]]) -> dict[str, Any]:
    deg = [r["tracking"]["meanRmseDeg"] for r in results if r["tracking"]["meanRmseDeg"] is not None]
    mm = [r["tracking"]["meanRmseMm"] for r in results if r["tracking"]["meanRmseMm"] is not None]
    judged = [r for r in results if r["success"] is not None]
    return {
        "episodes": len(results),
        "stable": all(r["stable"] for r in results),
        "meanRmseDeg": round(float(np.mean(deg)), 4) if deg else None,
        "meanRmseMm": round(float(np.mean(mm)), 4) if mm else None,
        "normalized": round(float(np.mean([r["tracking"]["normalized"] for r in results])), 5),
        "successRate": round(sum(r["success"]["ok"] for r in judged) / len(judged), 4) if judged else None,
    }


# ---------------------------------------------------------------------------------------------
# Calibration


def default_parameters(model: Any, stage: str, config: ReplayConfig, episode: Episode, objects: list[str]) -> list[dict[str, Any]]:
    """Robot stage: kp and kv of each driven servo, damping and armature of each driven joint.
    Contact stage: mass and friction of the given objects (default: the free bodies the success
    predicates name, else every free body)."""
    import mujoco

    if stage == "robot":
        joints = scene_joints(model)
        columns, _ = resolve_columns(joints, episode.state_names, config.unit, config.mapping)
        servos = _servos(model)
        parameters = []
        for column in columns:
            actuator = servos.get(column.joint.index)
            if actuator is None:
                continue
            name = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_ACTUATOR, actuator)
            if name:
                parameters.append({"target": "actuator", "name": name, "field": "kp"})
                parameters.append({"target": "actuator", "name": name, "field": "kv"})
            parameters.append({"target": "joint", "name": column.joint.name, "field": "damping"})
            parameters.append({"target": "joint", "name": column.joint.name, "field": "armature"})
        if not parameters:
            raise ReplayError("No recorded joint is driven by a position servo, so there is nothing to tune.")
        return parameters
    free_names = [_body_name(model, body) for body in _free_bodies(model)]
    named = {str(predicate.get(key)) for predicate in config.success for key in ("a", "b")}
    names = objects or [name for name in free_names if name in named] or free_names
    if not names:
        raise ReplayError("The scene has no free objects to calibrate.")
    parameters = []
    for name in names:
        body = _name_id(model, "body", name)
        parameters.append({"target": "body", "name": name, "field": "mass"})
        for geom in range(model.ngeom):
            geom_name = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, geom)
            colliding = model.geom_contype[geom] or model.geom_conaffinity[geom]
            if int(model.geom_bodyid[geom]) == body and geom_name and colliding:
                parameters.append({"target": "geom", "name": geom_name, "field": "friction"})
    return parameters


def _seed_value(model: Any, parameter: dict[str, Any]) -> float:
    value = read_parameter(model, parameter)
    if value > 0:
        return value
    # Search multiplies the current value, so an unset damping or kv starts from a small default.
    return {"kv": 1.0, "damping": 0.1, "armature": 0.01, "frictionloss": 0.01}.get(parameter["field"], 1.0)


def _score(stage: str, results: list[dict[str, Any]]) -> float:
    """Lower is better. Unstable runs lose; contact runs rank by task success, then tracking."""
    if not all(r["stable"] for r in results):
        return math.inf
    tracking = float(np.mean([r["tracking"]["normalized"] for r in results]))
    if stage == "robot":
        return tracking
    judged = [r for r in results if r["success"] is not None]
    if not judged:
        raise ReplayError("Contact calibration needs success predicates (the task outcome to reproduce).")
    failures = sum(not r["success"]["ok"] for r in judged) / len(judged)
    return failures + 0.1 * tracking


def _improves(score: float, best: float) -> bool:
    """Whether a candidate is better by more than MIN_RELATIVE_GAIN (any finite score beats inf)."""
    if math.isinf(best):
        return score < best
    return score < best - max(1e-9, MIN_RELATIVE_GAIN * abs(best))


def run_calibrate(bundle_path: Path, dataset_root: Path, output: Path, raw: dict[str, Any]) -> dict[str, Any]:
    config = parse_config(raw)
    stage = raw.get("stage")
    if stage not in ("robot", "contact"):
        raise ReplayError("stage must be robot or contact.")
    fit = _episodes(raw, "episodes")
    holdout = _episodes(raw, "holdout")
    if not fit:
        raise ReplayError("Give at least one episode to fit.")
    if set(fit) & set(holdout):
        raise ReplayError("An episode cannot be both fitted and held out.")
    budget = int(raw.get("maxEvaluations", 80))
    if not 1 <= budget <= MAX_EVALUATIONS:
        raise ReplayError(f"maxEvaluations must be 1-{MAX_EVALUATIONS}.")
    objects = [str(name) for name in raw.get("objects") or []]

    model, bundle = load_model(bundle_path)
    try:
        for parameter in config.parameters:
            if "value" in parameter:
                write_parameter(model, parameter, parameter["value"])
        fit_episodes = [load_episode(dataset_root, index) for index in fit]
        holdout_episodes = [load_episode(dataset_root, index) for index in holdout]
        requested = [check_parameter(item) for item in raw.get("tune") or []]
        tune = requested or default_parameters(model, stage, config, fit_episodes[0], objects)
        tune = [{key: p[key] for key in ("target", "name", "field")} for p in tune]
        original = {i: read_parameter(model, p) for i, p in enumerate(tune)}
        seeds = {i: _seed_value(model, p) for i, p in enumerate(tune)}
        current = dict(original)
        evaluations = 0

        def evaluate(values: dict[int, float], episodes: list[Episode]) -> tuple[float, list[dict[str, Any]]]:
            nonlocal evaluations
            trial = copy.copy(model)
            for index, parameter in enumerate(tune):
                write_parameter(trial, parameter, values[index])
            results = [replay_episode(trial, episode, config, keep_trajectory=False) for episode in episodes]
            evaluations += 1
            return _score(stage, results), results

        best_score, best = evaluate(original, fit_episodes)
        baseline = best
        for factors in SEARCH_FACTORS:
            for index in range(len(tune)):
                for factor in factors:
                    if evaluations >= budget:
                        break
                    candidate = dict(current)
                    candidate[index] = (current[index] or seeds[index]) * factor
                    try:
                        score, results = evaluate(candidate, fit_episodes)
                    except ReplayError:
                        continue
                    if _improves(score, best_score):
                        current, best_score, best = candidate, score, results
        summary_holdout = None
        if holdout_episodes:
            _, holdout_before = evaluate(original, holdout_episodes)
            _, holdout_after = evaluate(current, holdout_episodes)
            summary_holdout = {"before": summarize(holdout_before), "after": summarize(holdout_after)}
        tuned = copy.copy(model)
        for index, parameter in enumerate(tune):
            write_parameter(tuned, parameter, current[index])
        changes = []
        for index, parameter in enumerate(tune):
            if not math.isclose(current[index], original[index], rel_tol=1e-6, abs_tol=1e-12):
                change = {**parameter, "from": float(f"{original[index]:.6g}"), "value": float(f"{current[index]:.6g}")}
                start = original[index] or seeds[index]
                ratio = current[index] / start if start else 1.0
                if ratio >= FAR_FACTOR - 1e-9 or ratio <= 1 / FAR_FACTOR + 1e-9:
                    change["farFromStart"] = True
                if parameter["target"] == "body":
                    change["inertial"] = body_inertial(tuned, parameter["name"])
                changes.append(change)
        for episode in fit_episodes:
            _write_trajectory(output, replay_episode(tuned, episode, config, keep_trajectory=True))
    finally:
        bundle.close()
    return {
        "stage": stage,
        "evaluations": evaluations,
        "tuned": len(tune),
        "parameters": changes,
        "minRelativeGain": MIN_RELATIVE_GAIN,
        "fit": {"before": summarize(baseline), "after": summarize(best)},
        "holdout": summary_holdout,
        "perEpisode": [
            {"episode": r["episode"], "normalized": r["tracking"]["normalized"], "success": r["success"]} for r in best
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("replay", "calibrate"):
        command = commands.add_parser(name)
        command.add_argument("bundle", type=Path)
        command.add_argument("dataset", type=Path)
        command.add_argument("output", type=Path)
        command.add_argument("--config", required=True)
    arguments = parser.parse_args(argv)
    try:
        try:
            raw = json.loads(arguments.config)
        except json.JSONDecodeError as error:
            raise ReplayError("--config must be JSON.") from error
        if not isinstance(raw, dict):
            raise ReplayError("--config must be a JSON object.")
        run = run_replay if arguments.command == "replay" else run_calibrate
        result = run(arguments.bundle, arguments.dataset, arguments.output, raw)
    except (ReplayError, dataset_import.DatasetError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
