# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Agent Skills
============
Per-task instructions live in ``agents/skills/<agent>/<skill>/SKILL.md``:
a YAML front-matter block (``name``, ``description``, optional ``settings``)
followed by the instruction body. Agents pick the skill for the task they are
running. ``settings`` holds the adjustable defaults of that assistant (alert
thresholds, report length, ...); they are edited here, not in the UI.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import yaml

SKILLS_DIR = Path(__file__).parent / "skills"


@dataclass(frozen=True)
class Skill:
    name: str
    description: str
    body: str
    settings: dict = field(default_factory=dict)


def _parse(path: Path) -> Skill:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        raise ValueError(f"{path}: missing YAML front matter")
    _, front, body = text.split("---", 2)
    meta = yaml.safe_load(front) or {}
    name = meta.get("name") or path.parent.name
    return Skill(
        name=name,
        description=str(meta.get("description", "")).strip(),
        body=body.strip() + "\n",
        settings=dict(meta.get("settings") or {}),
    )


@lru_cache(maxsize=None)
def load_skills(agent: str) -> dict[str, Skill]:
    root = SKILLS_DIR / agent
    if not root.is_dir():
        return {}
    skills = [_parse(p) for p in sorted(root.glob("*/SKILL.md"))]
    return {s.name: s for s in skills}


def get_skill(agent: str, name: str) -> Skill:
    try:
        return load_skills(agent)[name]
    except KeyError:
        raise KeyError(f"Skill '{name}' not found for agent '{agent}' in {SKILLS_DIR / agent}") from None


def agent_settings(agent: str) -> dict:
    """Merge the ``settings`` of all of *agent*'s skills."""
    merged: dict = {}
    for skill in load_skills(agent).values():
        merged.update(skill.settings)
    return merged


def render(body: str, **values: object) -> str:
    """Fill ``{key}`` placeholders; other braces (e.g. JSON examples) are left alone."""
    for key, value in values.items():
        body = body.replace("{" + key + "}", str(value))
    return body
