# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Class Monitor Assistant
=======================
Keeps an eye on the class so the teacher does not have to read raw data.

Workflow (deterministic gather -> one LLM call):
  attendance | behavioral | mastery  -> class-level domain insight
  holistic                           -> overall insight for one student (attendance + behaviour + mastery)
  early_warning                      -> rule-based at-risk flags + short reasons
"""

from __future__ import annotations

import asyncio
import json
from typing import Literal

from pydantic import BaseModel, Field

from agents import toolsets as t
from agents.base import BaseAgent, parse_json

DOMAINS = ("attendance", "behavioral", "mastery", "holistic", "early_warning")


class EarlyWarningSettings(BaseModel):
    """Teacher-adjustable alert rules; defaults match the standard standing labels."""

    attendance_enabled: bool = True
    # "month" = latest month with attendance records, "overall" = all recorded days
    attendance_window: Literal["overall", "month"] = "overall"
    attendance_flag_below: float = Field(90, ge=0, le=100)
    attendance_high_below: float = Field(75, ge=0, le=100)
    behaviour_enabled: bool = True
    behaviour_flag_below: float = Field(1.5, ge=1, le=4)
    mastery_enabled: bool = True
    mastery_flag_at_or_below: int = Field(2, ge=1, le=6)
    mastery_high_at_or_below: int = Field(1, ge=1, le=6)


class MonitorSettings(EarlyWarningSettings):
    """Class Monitor Assistant settings: alert rules plus when it runs."""

    auto_run: bool = True
    schedule_enabled: bool = False
    schedule_frequency: Literal["daily", "weekly", "monthly"] = "weekly"
    schedule_weekday: int = Field(1, ge=0, le=6)
    schedule_hour: int = Field(6, ge=0, le=23)
    briefing_enabled: bool = False


# Keeps prompts well inside the local model's context window.
_MAX_DATA_CHARS = 12000

_SKILLS: dict[tuple[str, str], str] = {
    ("attendance", "class"): "attendance-class-insight",
    ("behavioral", "class"): "behaviour-class-insight",
    ("mastery", "class"): "mastery-class-insight",
    ("holistic", "student"): "holistic-student-insight",
}


def _clip(text: str) -> str:
    return text if len(text) <= _MAX_DATA_CHARS else text[:_MAX_DATA_CHARS] + "\n...[truncated]"


def _level_num(level: str | None) -> int:
    digits = "".join(ch for ch in str(level or "") if ch.isdigit())
    return int(digits) if digits else 0


class InsightAgent(BaseAgent):
    NAME = "insight"
    TITLE = "Class Monitor Assistant"
    DESCRIPTION = (
        "Watches attendance, behaviour and mastery data, keeps insights up to date "
        "and flags students who may need attention."
    )
    DUTIES = [
        "Refresh class and student insights when new data arrives",
        "Cross-check attendance, behaviour and mastery for each student",
        "Raise early-warning alerts for at-risk students",
    ]
    ICON = "Eye"
    SETTINGS = MonitorSettings

    async def run(
        self,
        domain: str,
        student_id: str | None = None,
        context: str = "",
    ) -> dict:
        if domain not in DOMAINS:
            raise ValueError(f"Unknown domain '{domain}'. Expected one of {DOMAINS}.")
        if domain == "early_warning":
            return await self.early_warning(self.current_settings())
        # Student-level insights are a single overall insight covering all three domains.
        if student_id and domain in ("attendance", "behavioral", "mastery"):
            domain = "holistic"
        if domain == "holistic" and not student_id:
            raise ValueError("The holistic insight requires a student_id.")

        scope = "student" if student_id else "class"
        data = await self.gather(domain, student_id)
        response = await self.write(domain, scope, data, student_id, context)
        return {"response": response}

    async def gather(self, domain: str, student_id: str | None) -> dict[str, str]:
        """Collect the MCP data needed for *domain*, keyed by a readable label."""
        if student_id and domain == "holistic":
            calls = {
                "profile": t.query_student_attributes(
                    student_id, ["studentId", "fullName", "grade", "classSection", "status"]
                ),
                "attendance": t.get_student_attendance_summary(student_id),
                "monthly attendance": t.get_student_attendance_by_month(student_id),
                "behaviour": t.get_student_behavioral_summary(student_id),
                "weekly behaviour trend": t.get_student_weekly_trend(student_id),
                "mastery": t.get_student_mastery(student_id),
                "exam results": t.get_student_exam_records(student_id),
            }
        elif domain == "attendance":
            calls = {"class attendance": t.get_class_attendance_summary()}
        elif domain == "behavioral":
            calls = {"class behaviour": t.get_class_behavioral_summary()}
        else:
            calls = {"class mastery": t.get_class_mastery_summary()}

        results = await asyncio.gather(*calls.values(), return_exceptions=True)
        return {
            label: (f"unavailable ({res})" if isinstance(res, Exception) else res)
            for label, res in zip(calls.keys(), results)
        }

    async def write(
        self,
        domain: str,
        scope: str,
        data: dict[str, str],
        student_id: str | None,
        context: str = "",
    ) -> str:
        data_text = _clip("\n\n".join(f"### {k}\n{v}" for k, v in data.items()))
        subject = f"Student: {student_id}\n" if student_id else "Scope: whole class\n"
        extra = f"\nTeacher context:\n{context}\n" if context else ""
        return await self.call_llm(
            [
                {"role": "system", "content": self.skill(_SKILLS[(domain, scope)])},
                {
                    "role": "user",
                    "content": f"{subject}{extra}\nData:\n{data_text}",
                },
            ],
            # Reasoning models spend part of max_tokens thinking, so the old 1024 cut replies short.
            max_tokens=4000,
        )

    async def _attendance_rates(self, window: str) -> tuple[list[dict], str]:
        """Per-student attendance rates for the chosen window, plus a label for it."""
        if window == "month":
            dates = (parse_json(await t.list_recorded_dates()) or {}).get("dates", [])
            if not dates:
                return [], ""
            month = dates[-1][:7]
            data = parse_json(await t.get_date_range_attendance(f"{month}-01", f"{month}-31")) or {}
            return data.get("students", []), f" in {month}"
        data = parse_json(await t.get_class_attendance_summary()) or {}
        return data.get("students", []), " overall"

    async def early_warning(self, settings: EarlyWarningSettings) -> dict:
        """Flag at-risk students with the teacher's rules; the LLM only words the briefing."""

        async def skip() -> None:
            return None

        att_res, beh_raw, mas_raw = await asyncio.gather(
            self._attendance_rates(settings.attendance_window) if settings.attendance_enabled else skip(),
            t.get_class_behavioral_summary() if settings.behaviour_enabled else skip(),
            t.get_class_mastery_summary() if settings.mastery_enabled else skip(),
            return_exceptions=True,
        )
        signals: dict[str, dict] = {}

        def add(sid: str, name: str | None, signal: str, high: bool) -> None:
            entry = signals.setdefault(sid, {"studentId": sid, "name": name or sid, "signals": [], "high": False})
            if name and entry["name"] == sid:
                entry["name"] = name
            entry["signals"].append(signal)
            entry["high"] = entry["high"] or high

        if isinstance(att_res, tuple):
            students, period = att_res
            for s in students:
                rate = s.get("attendance_rate")
                if isinstance(rate, (int, float)) and rate < settings.attendance_flag_below:
                    add(
                        s["student_id"],
                        s.get("full_name"),
                        f"attendance {rate}%{period} (below {settings.attendance_flag_below:g}%)",
                        rate < settings.attendance_high_below,
                    )

        beh = parse_json(beh_raw) if isinstance(beh_raw, str) else None
        for s in (beh or {}).get("students", []):
            avg = s.get("overall_avg")
            if isinstance(avg, (int, float)) and avg < settings.behaviour_flag_below:
                add(s["student_id"], None, f"behaviour avg {avg}/4 (below {settings.behaviour_flag_below:g})", False)

        mas = parse_json(mas_raw) if isinstance(mas_raw, str) else None
        for s in (mas or {}).get("students", []):
            level = _level_num(s.get("achievedLevel"))
            if 0 < level <= settings.mastery_flag_at_or_below:
                add(
                    s["studentId"],
                    s.get("fullName"),
                    f"mastery {s.get('achievedLevel')} in {s.get('subject')}",
                    level <= settings.mastery_high_at_or_below,
                )

        flags = []
        for entry in signals.values():
            severity = "high" if entry["high"] or len(entry["signals"]) >= 2 else "watch"
            flags.append(
                {
                    "studentId": entry["studentId"],
                    "name": entry["name"],
                    "severity": severity,
                    "reason": "; ".join(entry["signals"]),
                }
            )
        flags.sort(key=lambda f: (f["severity"] != "high", f["name"]))

        if not flags:
            return {"response": "No students currently meet the early-warning criteria.", "flags": []}

        summary = await self.call_llm(
            [
                {"role": "system", "content": self.skill("early-warning-briefing")},
                {
                    "role": "user",
                    "content": (
                        "These students were flagged by the early-warning rules:\n"
                        f"{json.dumps(flags, indent=1)}"
                    ),
                },
            ],
            max_tokens=3000,
        )
        return {"response": summary, "flags": flags}
