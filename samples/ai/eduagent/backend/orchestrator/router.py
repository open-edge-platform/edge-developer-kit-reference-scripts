# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Intent Router
=============
Decides which workflow assistant handles a chat query and, for the Teacher
Q&A Assistant, which data toolsets it should load (keeps the ReAct prompt
small enough for the local model). Falls back to keywords if the LLM fails.
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field

import httpx

from agents.insight_agent import DOMAINS
from agents.skills import get_skill, render
from agents.toolsets import TOOLSETS

WORKFLOWS: dict[str, str] = {
    "assistant": "Answer a specific question by looking up data (default).",
    "insight": (
        "Monitoring requests: 'who is at risk', early warnings, a class/student insight "
        "for attendance, behavioral or mastery, or a holistic cross-domain profile of one student."
    ),
    "report": "Draft a full progress report for one specific student.",
}

TOOLSET_HINTS: dict[str, str] = {
    "students": "roster, profiles, guardian contact, enrollment status",
    "attendance": "attendance records, absences, rates",
    "behavioral": "weekly behaviour ratings",
    "mastery": "levels, mastery assessments, curriculum standards, next target standards",
    "marking": "graded exam papers, scores, question difficulty",
    "insights": "stored AI insights",
    "reports": "stored progress reports and approval status",
}


@dataclass
class Route:
    workflow: str = "assistant"
    toolsets: list[str] = field(default_factory=list)
    domain: str | None = None


_TOOLSET_KEYWORDS: list[tuple[list[str], str]] = [
    (["attendance", "absent", "absence", "excused", "present", "late"], "attendance"),
    (["behav", "participation", "collaboration", "discipline", "responsibility"], "behavioral"),
    (["mastery", "level", "l1", "l2", "l3", "l4", "l5", "l6", "standard", "curriculum", "subject", "target"], "mastery"),
    (["exam", "score", "marks", "graded", "question", "pass"], "marking"),
    (["report", "approved", "pending"], "reports"),
    (["insight"], "insights"),
    (["student", "roster", "profile", "enrol", "guardian", "contact"], "students"),
]


def _keyword_route(query: str, student_id: str | None) -> Route:
    q = query.lower()
    if any(k in q for k in ("at risk", "at-risk", "early warning", "who needs attention")):
        return Route(workflow="insight", domain="early_warning")
    if student_id and any(k in q for k in ("holistic", "overall profile", "cross-domain", "correlat")):
        return Route(workflow="insight", domain="holistic")
    if student_id and re.search(r"\b(draft|write|generate|prepare)\b.*\breport\b", q):
        return Route(workflow="report")
    toolsets = [name for keys, name in _TOOLSET_KEYWORDS if any(k in q for k in keys)]
    return Route(toolsets=toolsets[:3] or ["students", "insights"])


class IntentRouter:
    """LLM-powered workflow router with keyword fallback."""

    def __init__(self) -> None:
        self._api_base = os.getenv("LLM_BASE_URL", "http://localhost:8081/v1")
        self._api_key = os.getenv("OPENAI_API_KEY", "dummy")
        self._model = os.getenv("LLM_MODEL", "dummy")

    async def route(self, query: str, student_id: str | None = None) -> Route:
        try:
            route = await self._llm_route(query)
        except Exception:
            return _keyword_route(query, student_id)
        # Student-scoped workflows cannot run without a student.
        if not student_id and (route.workflow == "report" or route.domain == "holistic"):
            return _keyword_route(query, None)
        return route

    async def _llm_route(self, query: str) -> Route:
        system_prompt = render(
            get_skill("orchestrator", "intent-routing").body,
            workflows="\n".join(f'  "{k}": {v}' for k, v in WORKFLOWS.items()),
            toolsets="\n".join(f'  "{k}": {v}' for k, v in TOOLSET_HINTS.items()),
            domains=", ".join(DOMAINS),
        )
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                f"{self._api_base}/chat/completions",
                headers={"Authorization": f"Bearer {self._api_key}"},
                json={
                    "model": self._model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": query},
                    ],
                    "temperature": 0.0,
                    "max_tokens": 96,
                },
            )
            resp.raise_for_status()

        raw = resp.json()["choices"][0]["message"]["content"] or ""
        raw = re.sub(r"<think>[\s\S]*?</think>", "", raw)
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            raise ValueError(f"LLM returned non-JSON: {raw!r}")
        data = json.loads(match.group())

        workflow = data.get("workflow")
        if workflow not in WORKFLOWS:
            raise ValueError(f"Unknown workflow {workflow!r}")
        if workflow == "insight":
            domain = data.get("domain")
            if domain not in DOMAINS:
                raise ValueError(f"Unknown domain {domain!r}")
            return Route(workflow="insight", domain=domain)
        if workflow == "report":
            return Route(workflow="report")
        toolsets = [t for t in data.get("toolsets", []) if t in TOOLSETS][:3]
        return Route(toolsets=toolsets or ["students", "insights"])
