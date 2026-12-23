# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Detect movable objects that start inside other geometry.

MuJoCo resolves an initial interpenetration by pushing the bodies apart on the first steps. A
free object authored a few centimetres inside a table or the robot is launched sideways and can
jam the arm, so controllers then fail with unrelated reasons (a waypoint is never reached).
Checking the restored state before an attempt reports the real cause instead.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

# Resting contacts penetrate by well under a millimetre; authored overlaps are much deeper.
DEFAULT_OVERLAP_TOLERANCE = 0.005
# Boxes placed over a splat scan's tables in Scene Builder (Build > Splat > Table): worldbody
# geoms named scan_table, scan_table_2, ...
SCAN_TABLE_NAME = re.compile(r"scan_table(_\d+)?")


@dataclass(frozen=True)
class InitialOverlap:
    """A free-moving ``body`` whose geometry starts ``depth`` metres inside ``other``."""

    body: str
    other: str
    depth: float
    other_geom: str | None = None

    @property
    def scan_table(self) -> bool:
        return SCAN_TABLE_NAME.fullmatch(self.other) is not None

    def describe(self) -> str:
        target = f"the table ('{self.other}')" if self.scan_table else f"'{self.other}'"
        return f"'{self.body}' starts {self.depth * 1000:.0f} mm inside {target}."

    def hint(self) -> str:
        if self.scan_table:
            return (
                "In Scene Builder, open Build > Splat > Table and press Drop next to the object (or "
                "move it up onto the table), then save and generate the scene states again."
            )
        return "Move the object so it does not overlap, then save and generate the scene states again."


def _name(mujoco: Any, model: Any, kind: Any, index: int) -> str | None:
    return mujoco.mj_id2name(model, kind, index) or None


def find_initial_overlaps(
    mujoco: Any,
    model: Any,
    data: Any,
    *,
    tolerance: float = DEFAULT_OVERLAP_TOLERANCE,
) -> list[InitialOverlap]:
    """Return free bodies penetrating other geometry by more than ``tolerance`` in ``data``.

    Runs ``mj_forward`` (kinematics and collision only; the state is not advanced). Each pair of a
    free body and the body it overlaps is reported once with its deepest contact, deepest first.
    """
    mujoco.mj_forward(model, data)
    body_root = model.body_rootid
    free_joint = int(mujoco.mjtJoint.mjJNT_FREE)

    def free_root(body: int) -> int | None:
        root = int(body_root[body])
        joint = int(model.body_jntadr[root])
        if root > 0 and joint >= 0 and int(model.jnt_type[joint]) == free_joint:
            return root
        return None

    deepest: dict[tuple[str, str], tuple[float, str | None]] = {}
    for index in range(int(data.ncon)):
        contact = data.contact[index]
        depth = -float(contact.dist)
        if depth <= tolerance:
            continue
        geoms = (int(contact.geom1), int(contact.geom2))
        bodies = tuple(int(model.geom_bodyid[geom]) for geom in geoms)
        roots = tuple(free_root(body) for body in bodies)
        if roots[0] is not None and roots[0] == roots[1]:
            continue
        for side in (0, 1):
            root = roots[side]
            if root is None:
                continue
            other_geom, other_body = geoms[1 - side], bodies[1 - side]
            other_root = roots[1 - side]
            other = (
                _name(mujoco, model, mujoco.mjtObj.mjOBJ_BODY, other_root)
                if other_root is not None
                else _name(mujoco, model, mujoco.mjtObj.mjOBJ_BODY, other_body)
                if other_body > 0
                else _name(mujoco, model, mujoco.mjtObj.mjOBJ_GEOM, other_geom)
            ) or ("world" if other_body == 0 else f"body {other_body}")
            body = _name(mujoco, model, mujoco.mjtObj.mjOBJ_BODY, root) or f"body {root}"
            key = (body, other)
            if depth > deepest.get(key, (0.0, None))[0]:
                deepest[key] = (depth, _name(mujoco, model, mujoco.mjtObj.mjOBJ_GEOM, other_geom))
            # A pair of free bodies is one overlap; report it from the first side only.
            break
    return [
        InitialOverlap(body, other, depth, other_geom)
        for (body, other), (depth, other_geom) in sorted(deepest.items(), key=lambda item: -item[1][0])
    ]


@dataclass(frozen=True)
class ContactAllowance:
    """Intended contact between two bodies (stacking, assembly) up to ``max_depth`` metres."""

    first: str
    second: str
    max_depth: float

    def allows(self, overlap: InitialOverlap) -> bool:
        return {overlap.body, overlap.other} == {self.first, self.second} and overlap.depth <= self.max_depth


def parse_contact_allowance(text: str) -> ContactAllowance:
    """``BODY:OTHER`` or ``BODY:OTHER:MM`` (default 20 mm), as passed to ``--allow-contact``."""
    parts = [part.strip() for part in text.split(":")]
    if len(parts) not in (2, 3) or not parts[0] or not parts[1] or parts[0] == parts[1]:
        raise ValueError(f"'{text}' is not BODY:OTHER or BODY:OTHER:MM.")
    depth_mm = 20.0
    if len(parts) == 3:
        try:
            depth_mm = float(parts[2])
        except ValueError:
            raise ValueError(f"'{parts[2]}' is not a depth in millimetres.") from None
        if not 0 < depth_mm <= 200:
            raise ValueError("The allowed contact depth must be between 0 and 200 mm.")
    return ContactAllowance(parts[0], parts[1], depth_mm / 1000.0)


def without_allowed(
    overlaps: list[InitialOverlap], allowances: tuple[ContactAllowance, ...] | list[ContactAllowance]
) -> list[InitialOverlap]:
    """Overlaps that no allowance covers; deeper-than-allowed contact is still reported."""
    return [overlap for overlap in overlaps if not any(rule.allows(overlap) for rule in allowances)]
