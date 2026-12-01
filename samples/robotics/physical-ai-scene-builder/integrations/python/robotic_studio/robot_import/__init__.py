# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""Convert robot descriptions (USD and MJCF) into a namespaced-insertable MJCF plus mesh files.

The result follows the contract of the editor's robot insertion: one ``<default>`` tree of named
classes, flat mesh file names, only ``<body>`` elements under ``<worldbody>``, and no global
``<option>``/``<size>``/``<visual>``/``<keyframe>`` sections.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path


class RobotImportError(ValueError):
    """The robot cannot be converted (unreadable, unsupported, or over the size budget)."""


@dataclass
class RobotImport:
    """A converted robot: MJCF text, its mesh and texture files (flat names), and a JSON-able report."""

    name: str
    mjcf: str
    meshes: dict[str, bytes]
    info: dict = field(default_factory=dict)


def write_result(robot: RobotImport, output: Path) -> None:
    """Writes ``robot.xml``, the mesh and texture files, and ``robot.json`` into ``output``."""
    output.mkdir(parents=True, exist_ok=True)
    (output / "robot.xml").write_text(robot.mjcf, encoding="utf-8")
    for filename, data in robot.meshes.items():
        (output / filename).write_bytes(data)
    (output / "robot.json").write_text(json.dumps(robot.info, indent=2), encoding="utf-8")


def validate_with_mujoco(robot: RobotImport) -> None:
    """Compile the robot on its own so a broken conversion fails here, not later in the editor."""
    import mujoco

    try:
        mujoco.MjModel.from_xml_string(robot.mjcf, robot.meshes)
    except ValueError as error:
        raise RobotImportError(f"MuJoCo could not compile the converted robot: {error}") from error
