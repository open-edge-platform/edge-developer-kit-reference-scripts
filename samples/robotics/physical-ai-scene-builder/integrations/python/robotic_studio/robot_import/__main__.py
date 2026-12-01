# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""``python -m robotic_studio.robot_import <robot folder> <output folder> [--format usd|mjcf]``."""

import argparse
import sys
from pathlib import Path

from robotic_studio.usd_import import USD_EXTENSIONS


def detect_format(folder: Path) -> str:
    """USD when the folder has a USD layer, else MJCF."""
    for path in folder.rglob("*"):
        if path.suffix.lower() in USD_EXTENSIONS and path.is_file():
            return "usd"
    return "mjcf"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("input", nargs="?")
    parser.add_argument("--format", choices=["auto", "usd", "mjcf"], default="auto")
    known, rest = parser.parse_known_args(argv)
    forwarded = ([known.input] if known.input else []) + rest
    robot_format = known.format
    if robot_format == "auto":
        robot_format = detect_format(Path(known.input)) if known.input else "usd"
    # Each converter imports only what it needs: USD needs pxr, MJCF only MuJoCo.
    if robot_format == "mjcf":
        from robotic_studio.robot_import.mjcf import main as convert
    else:
        from robotic_studio.robot_import.usd import main as convert
    return convert(forwarded)


if __name__ == "__main__":
    sys.exit(main())
