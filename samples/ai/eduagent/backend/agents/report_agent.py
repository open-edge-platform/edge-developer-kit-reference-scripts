# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Report Writing Assistant
========================
Prepares a termly progress report draft from fresh data for the teacher to
review and approve.

Workflow: gather -> evidence snapshot -> teacher view -> parent view.

Every number in the report comes from the evidence snapshot, which is built
deterministically from the database. The LLM only words the statements and
must cite the evidence IDs each statement relies on; the risk flag is
rule-based. The frontend re-checks citations and numbers before approval.
"""

from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timezone
from typing import Any, Literal

from llama_index.core.workflow import Event, StartEvent, StopEvent, Workflow, step
from pydantic import BaseModel, Field

from agents import toolsets as t
from agents.base import BaseAgent, parse_json
from agents.insight_agent import EarlyWarningSettings, InsightAgent


class ReportSettings(BaseModel):
    # Both views are always drafted; audience only picks the one opened first.
    audience: Literal["parent", "teacher"] = "parent"
    length: Literal["brief", "standard", "detailed"] = "standard"
    language: Literal["english"] = "english"
    include_exams: bool = True
    include_plan: bool = True


class Observation(BaseModel):
    date: str = Field(default="", max_length=40)
    note: str = Field(default="", max_length=2000)


_LANGUAGE = {"english": "Write in English."}
# (items per list, max_tokens per LLM call). Budgets are generous because
# reasoning models spend part of max_tokens thinking before the JSON answer.
_LENGTH = {"brief": (2, 3000), "standard": (3, 4000), "detailed": (4, 5000)}

LEVEL_NAMES = {1: "Recall", 2: "Understand", 3: "Apply", 4: "Analyse", 5: "Evaluate", 6: "Create"}
BEHAVIOUR_LABELS = {1: "Needs Support", 2: "Developing", 3: "Consistent", 4: "Exemplary"}
BEHAVIOUR_CATEGORIES = ("participation", "collaboration", "discipline", "responsibility")
OWNERS = ("teacher", "student", "parent")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_MAX_EXAMS = 5
_MAX_OBSERVATIONS = 5


# ---------------------------------------------------------------------------
# Evidence snapshot (deterministic, no LLM)
# ---------------------------------------------------------------------------


def _num(value: Any) -> float | None:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _fmt(value: float) -> str:
    return str(int(value)) if float(value).is_integer() else f"{value:.1f}"


def _level_num(level: Any) -> int:
    digits = "".join(ch for ch in str(level or "") if ch.isdigit())
    return int(digits) if digits else 0


def _month_label(month: str) -> str:
    try:
        year, mon = month.split("-")[:2]
        return f"{_MONTHS[int(mon) - 1]} {year}"
    except (ValueError, IndexError):
        return month


def _slug(text: str) -> str:
    return re.sub(r"[^A-Z0-9]+", "-", text.upper()).strip("-")[:16] or "SUBJECT"


def build_evidence(
    data: dict[str, str],
    observations: list[Observation],
    rules: EarlyWarningSettings,
    include_exams: bool,
) -> dict:
    """Turn the raw MCP results into citable facts plus structured data for rendering."""
    facts: list[dict] = []

    def fact(fid: str, domain: str, label: str, value: str, detail: str = "", source: str = "") -> None:
        facts.append(
            {"id": fid, "domain": domain, "label": label, "value": value, "detail": detail, "source": source}
        )

    profile = ((parse_json(data.get("profile", "")) or {}).get("students") or [{}])[0]

    # Attendance
    att = parse_json(data.get("attendance", "")) or {}
    monthly = (parse_json(data.get("monthly attendance", "")) or {}).get("monthly_trend") or []
    attendance = None
    rate = _num(att.get("attendance_rate"))
    if rate is not None:
        breakdown = att.get("status_breakdown") or {}
        late = sum(v for k, v in breakdown.items() if str(k).startswith("Late") and isinstance(v, int))
        attendance = {
            "rate": rate,
            "attended": att.get("attended_days"),
            "total": att.get("total_days"),
            "absent": att.get("absent_days"),
            "late": late,
            "standing": att.get("standing"),
            "monthly": [
                {"month": m.get("month"), "rate": m.get("attendance_rate")}
                for m in monthly
                if _num(m.get("attendance_rate")) is not None
            ],
        }
        fact(
            "ATT",
            "attendance",
            "Attendance rate",
            f"{_fmt(rate)}%",
            f"{att.get('attended_days')} of {att.get('total_days')} school days attended ({att.get('standing')})",
            "Attendance register",
        )
        if late:
            fact("ATT-LATE", "attendance", "Late arrivals", f"{late} days", "Counted as attended", "Attendance register")
        absent_dates = att.get("absent_dates") or []
        if absent_dates:
            fact(
                "ATT-ABS",
                "attendance",
                "Days absent",
                f"{len(absent_dates)} days",
                ", ".join(absent_dates[:10]) + (" ..." if len(absent_dates) > 10 else ""),
                "Attendance register",
            )
        for m in monthly:
            m_rate = _num(m.get("attendance_rate"))
            if m_rate is None or not m.get("month"):
                continue
            fact(
                f"ATT-{m['month']}",
                "attendance",
                f"Attendance {_month_label(m['month'])}",
                f"{_fmt(m_rate)}%",
                f"{m.get('attended_days')} of {m.get('total_days')} days",
                "Attendance register",
            )

    # Behaviour
    beh = parse_json(data.get("behaviour", "")) or {}
    weekly = (parse_json(data.get("weekly behaviour trend", "")) or {}).get("trend") or []
    behaviour = None
    overall = _num(beh.get("overall_avg"))
    if overall is not None:
        categories = {c: _num(beh.get(f"{c}_avg")) for c in BEHAVIOUR_CATEGORIES}
        behaviour = {
            "overall": overall,
            "label": beh.get("label"),
            "weeks": beh.get("weeks_recorded"),
            "categories": {c: v for c, v in categories.items() if v is not None},
            "trend": [
                {"week": w.get("week_key"), "avg": w.get("week_avg")}
                for w in weekly
                if _num(w.get("week_avg")) is not None
            ],
        }
        fact(
            "BEH",
            "behaviour",
            "Behaviour overall",
            f"{_fmt(overall)}/4 ({beh.get('label')})",
            f"Average of {beh.get('weeks_recorded')} weekly ratings",
            "Weekly behaviour ratings",
        )
        for cat, value in categories.items():
            if value is not None:
                fact(
                    f"BEH-{cat[:4].upper()}",
                    "behaviour",
                    cat.capitalize(),
                    f"{_fmt(value)}/4 ({BEHAVIOUR_LABELS.get(round(value), '')})",
                    "",
                    "Weekly behaviour ratings",
                )
        week_avgs = [w["avg"] for w in behaviour["trend"]]
        if len(week_avgs) >= 4:
            half = len(week_avgs) // 2
            first = sum(week_avgs[:half]) / half
            last = sum(week_avgs[-half:]) / half
            direction = "improving" if last - first >= 0.25 else "declining" if first - last >= 0.25 else "steady"
            behaviour["direction"] = direction
            fact(
                "BEH-TREND",
                "behaviour",
                "Behaviour trend",
                f"{first:.1f} to {last:.1f} out of 4 ({direction})",
                f"First {half} weeks vs last {half} weeks, {behaviour['trend'][0]['week']} to {behaviour['trend'][-1]['week']}",
                "Weekly behaviour ratings",
            )

    # Mastery
    mas = parse_json(data.get("mastery", "")) or {}
    subjects: list[dict] = []
    used_slugs: set[str] = set()
    for s in mas.get("subjects") or []:
        name = s.get("subject") or "Subject"
        slug = _slug(name)
        while slug in used_slugs:
            slug += "X"
        used_slugs.add(slug)
        level = _level_num(s.get("achievedLevel"))
        nt = s.get("nextTarget") or None
        subjects.append(
            {
                "id": slug,
                "subject": name,
                "term": s.get("term"),
                "level": level,
                "examGrade": s.get("examGrade"),
                "mastered": s.get("masteredCount"),
                "total": s.get("totalCount"),
                "rate": s.get("masteryRate"),
                "nextTarget": (
                    {
                        "standardCode": nt.get("standardCode"),
                        "description": nt.get("description"),
                        "requiredLevel": _level_num(nt.get("requiredLevel")),
                    }
                    if nt
                    else None
                ),
            }
        )
        detail = [f"{s.get('masteredCount')} of {s.get('totalCount')} learning standards mastered ({s.get('masteryRate')}%)"]
        if s.get("examGrade"):
            detail.append(f"Exam grade {s['examGrade']}")
        if s.get("term"):
            detail.append(str(s["term"]))
        fact(
            f"MAS-{slug}",
            "mastery",
            f"{name} mastery",
            f"L{level} ({LEVEL_NAMES[level]})" if level in LEVEL_NAMES else "Not yet assessed",
            "; ".join(detail),
            "Classroom mastery assessments",
        )
        if nt:
            fact(
                f"NXT-{slug}",
                "mastery",
                f"{name} next target",
                f"Standard {nt.get('standardCode')}",
                f"{nt.get('description')} (needs {nt.get('requiredLevel')})",
                "Curriculum standards",
            )

    # Exams (most recent first)
    exams: list[dict] = []
    if include_exams:
        records = (parse_json(data.get("exam results", "")) or {}).get("records") or []
        records = sorted(records, key=lambda r: str(r.get("timestamp") or ""), reverse=True)[:_MAX_EXAMS]
        for i, r in enumerate(records, 1):
            date = str(r.get("timestamp") or "")[:10]
            exams.append(
                {
                    "id": f"EXM-{i}",
                    "date": date,
                    "awarded": r.get("totalAwarded"),
                    "max": r.get("totalMax"),
                    "percentage": r.get("percentage"),
                    "passed": bool(r.get("passed")),
                }
            )
            fact(
                f"EXM-{i}",
                "exam",
                f"Marked exam paper {date}",
                f"{r.get('totalAwarded')}/{r.get('totalMax')} marks ({r.get('percentage')}%)",
                "Passed" if r.get("passed") else "Below the pass mark",
                "AI Exam Marker, teacher-reviewed",
            )

    # Teacher observations
    for i, o in enumerate([o for o in observations if o.note.strip()][:_MAX_OBSERVATIONS], 1):
        note = o.note.strip()
        fact(
            f"OBS-{i}",
            "observation",
            f"Teacher observation {o.date}".strip(),
            note[:240] + ("..." if len(note) > 240 else ""),
            "",
            "Teacher observation log",
        )

    # Class comparison
    cls_att = parse_json(data.get("class attendance", "")) or {}
    cls_beh = parse_json(data.get("class behaviour", "")) or {}
    comparison: dict = {}
    if _num(cls_att.get("class_average_rate")) is not None:
        comparison["attendanceRate"] = cls_att["class_average_rate"]
        fact(
            "CLS-ATT",
            "class",
            "Class attendance average",
            f"{_fmt(cls_att['class_average_rate'])}%",
            f"{cls_att.get('student_count')} students",
            "Attendance register",
        )
    if _num(cls_beh.get("class_average")) is not None:
        comparison["behaviourAvg"] = cls_beh["class_average"]
        fact(
            "CLS-BEH",
            "class",
            "Class behaviour average",
            f"{_fmt(cls_beh['class_average'])}/4 ({cls_beh.get('class_label')})",
            f"{cls_beh.get('student_count')} students",
            "Weekly behaviour ratings",
        )

    months = [m["month"] for m in (attendance or {}).get("monthly", []) if m.get("month")]
    weeks = [w["week"] for w in (behaviour or {}).get("trend", []) if w.get("week")]
    period = {
        "from": months[0] if months else (weeks[0] if weeks else ""),
        "to": months[-1] if months else (weeks[-1] if weeks else ""),
    }

    return {
        "version": 1,
        "capturedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "period": period,
        "student": {
            "studentId": profile.get("studentId"),
            "fullName": profile.get("fullName"),
            "grade": profile.get("grade"),
            "classSection": profile.get("classSection"),
        },
        "attendance": attendance,
        "behaviour": behaviour,
        "mastery": subjects,
        "exams": exams,
        "classComparison": comparison,
        "risk": _risk(attendance, behaviour, subjects, exams, rules),
        "facts": facts,
    }


def _risk(
    attendance: dict | None,
    behaviour: dict | None,
    subjects: list[dict],
    exams: list[dict],
    rules: EarlyWarningSettings,
) -> dict:
    """Rule-based risk flag using the teacher's early-warning thresholds."""
    reasons: list[dict] = []
    level = 0

    def add(severity: int, text: str, evidence: list[str]) -> None:
        nonlocal level
        level = max(level, severity)
        reasons.append({"text": text, "evidence": evidence})

    if rules.attendance_enabled and attendance:
        rate = attendance["rate"]
        if rate < rules.attendance_high_below:
            add(2, f"Attendance {_fmt(rate)}% is below {_fmt(rules.attendance_high_below)}%", ["ATT"])
        elif rate < rules.attendance_flag_below:
            add(1, f"Attendance {_fmt(rate)}% is below {_fmt(rules.attendance_flag_below)}%", ["ATT"])
    if rules.behaviour_enabled and behaviour and behaviour["overall"] < rules.behaviour_flag_below:
        add(1, f"Behaviour average {_fmt(behaviour['overall'])}/4 is below {_fmt(rules.behaviour_flag_below)}", ["BEH"])
    if rules.mastery_enabled:
        for s in subjects:
            if not s["level"]:
                continue
            if s["level"] <= rules.mastery_high_at_or_below:
                add(2, f"{s['subject']} at L{s['level']}", [f"MAS-{s['id']}"])
            elif s["level"] <= rules.mastery_flag_at_or_below:
                add(1, f"{s['subject']} at L{s['level']}", [f"MAS-{s['id']}"])
    if exams and not exams[0]["passed"]:
        add(1, f"Latest marked exam {exams[0]['percentage']}% is below the pass mark", ["EXM-1"])

    return {"level": ("None", "Watch", "High")[level], "reasons": reasons}


def _metrics(evidence: dict) -> dict:
    """Headline numbers stored in their own columns for listing and querying."""
    metrics: dict = {}
    if evidence.get("attendance"):
        metrics["attendanceRate"] = evidence["attendance"]["rate"]
    if evidence.get("behaviour"):
        metrics["behaviorAvg"] = evidence["behaviour"]["overall"]
    levels = [s["level"] for s in evidence.get("mastery", []) if s["level"]]
    if levels:
        metrics["masteryLevel"] = f"L{round(sum(levels) / len(levels))}"
    return metrics


def facts_text(evidence: dict) -> str:
    lines = []
    for f in evidence["facts"]:
        line = f"[{f['id']}] {f['label']}: {f['value']}"
        if f["detail"]:
            line += f" - {f['detail']}"
        lines.append(line)
    return "\n".join(lines) or "(no data recorded)"


# ---------------------------------------------------------------------------
# LLM output parsing
# ---------------------------------------------------------------------------

_REF_ID = r"[A-Z]{3}(?:-[A-Z0-9-]+)?"
# Inline citations such as "[ATT]" or "[ATT-2026-08, BEH-TREND]"
_INLINE_REF = re.compile(rf"\s*\[\s*({_REF_ID}(?:\s*,\s*{_REF_ID})*)\s*\]")


def _extract_json(text: str) -> dict | None:
    text = re.sub(r"```(?:json)?", "", text or "")
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        value = json.loads(text[start : end + 1])
    except ValueError:
        return None
    return value if isinstance(value, dict) else None


def _statement(item: Any, with_owner: bool = False) -> dict | None:
    if isinstance(item, str):
        text, refs, owner = item, [], None
    elif isinstance(item, dict):
        text, refs, owner = item.get("text") or "", item.get("evidence") or [], item.get("owner")
    else:
        return None
    if isinstance(refs, str):
        refs = [refs]
    refs = [str(r).strip().strip("[]") for r in refs if str(r).strip()]
    # Move inline citations into the evidence list
    for group in _INLINE_REF.findall(str(text)):
        refs += [r.strip() for r in group.split(",")]
    text = _INLINE_REF.sub("", str(text)).strip()
    if not text:
        return None
    result: dict = {"text": text, "evidence": list(dict.fromkeys(refs))[:6]}
    if with_owner:
        result["owner"] = owner if owner in OWNERS else "teacher"
    return result


def _statements(items: Any, limit: int, with_owner: bool = False) -> list[dict]:
    if not isinstance(items, list):
        return []
    parsed = [_statement(i, with_owner) for i in items]
    return [p for p in parsed if p][:limit]


def _fallback_teacher(evidence: dict, include_plan: bool) -> dict:
    """Template teacher view used when the LLM reply cannot be parsed."""
    facts = {f["id"]: f for f in evidence["facts"]}
    parts, refs = [], []
    ids = [fid for fid in ("ATT", "BEH") if fid in facts] + [f"MAS-{s['id']}" for s in evidence["mastery"]]
    for fid in ids:
        parts.append(f"{facts[fid]['label']} {facts[fid]['value']}")
        refs.append(fid)
    actions = []
    if include_plan:
        for s in evidence["mastery"]:
            fid = f"NXT-{s['id']}"
            if fid in facts:
                actions.append(
                    {"text": f"Work towards {facts[fid]['value']}: {facts[fid]['detail']}.", "owner": "teacher", "evidence": [fid]}
                )
    return {
        "summary": {"text": ("; ".join(parts) + ".") if parts else "No data recorded yet.", "evidence": refs},
        "strengths": [],
        "concerns": [dict(r) for r in evidence["risk"]["reasons"]],
        "actions": actions,
    }


_EMPTY_PARENT = {"headline": {"text": "", "evidence": []}, "strengths": [], "focus": [], "home": []}


# ---------------------------------------------------------------------------
# Workflow
# ---------------------------------------------------------------------------


class DataGathered(Event):
    student_id: str
    data: dict


class EvidenceBuilt(Event):
    evidence: dict


class TeacherDrafted(Event):
    evidence: dict
    teacher: dict
    fallback: bool


class _ReportWorkflow(Workflow):
    def __init__(
        self,
        agent: "ReportAgent",
        settings: ReportSettings,
        rules: EarlyWarningSettings,
        observations: list[Observation],
        **kwargs,
    ) -> None:
        super().__init__(**kwargs)
        self._agent = agent
        self._settings = settings
        self._rules = rules
        self._observations = observations
        self._monitor = InsightAgent()

    @step
    async def gather(self, ev: StartEvent) -> DataGathered:
        data = await self._monitor.gather("holistic", ev.student_id)
        profile = ((parse_json(data.get("profile", "")) or {}).get("students") or [{}])[0]
        section = profile.get("classSection") or ""
        if section:
            labels = ("class attendance", "class behaviour")
            results = await asyncio.gather(
                t.get_class_attendance_summary(section),
                t.get_class_behavioral_summary(section),
                return_exceptions=True,
            )
            for label, res in zip(labels, results):
                if not isinstance(res, Exception):
                    data[label] = res
        return DataGathered(student_id=ev.student_id, data=data)

    @step
    async def evidence(self, ev: DataGathered) -> EvidenceBuilt:
        evidence = build_evidence(ev.data, self._observations, self._rules, self._settings.include_exams)
        return EvidenceBuilt(evidence=evidence)

    @step
    async def teacher_view(self, ev: EvidenceBuilt) -> TeacherDrafted:
        s = self._settings
        n, max_tokens = _LENGTH[s.length]
        risk = ev.evidence["risk"]
        risk_text = risk["level"] + "".join(
            f"\n- {r['text']} [{', '.join(r['evidence'])}]" for r in risk["reasons"]
        )
        actions_rule = (
            f"- actions: {n} concrete actions for next term. Tie each to a next target (NXT-...) "
            "or a concern, and set owner to teacher, student or parent."
            if s.include_plan
            else "- actions: return an empty list []."
        )
        prompt = (
            f"Evidence (each line starts with its ID):\n{facts_text(ev.evidence)}\n\n"
            f"Risk flag (rule-based, already decided): {risk_text}\n\n"
            "Draft the TEACHER view of the progress report.\n"
            "Additional rules:\n"
            f"- strengths: up to {n}. concerns: up to {n}; leave empty if there are none.\n"
            f"{actions_rule}\n"
            f"- {_LANGUAGE[s.language]}"
        )
        reply = await self._agent.call_llm(
            [
                {"role": "system", "content": self._agent.skill("report-teacher-view")},
                {"role": "user", "content": prompt},
            ],
            max_tokens=max_tokens,
        )
        parsed = _extract_json(reply)
        summary = _statement(parsed.get("summary")) if parsed else None
        if not parsed or not summary:
            return TeacherDrafted(
                evidence=ev.evidence, teacher=_fallback_teacher(ev.evidence, s.include_plan), fallback=True
            )
        teacher = {
            "summary": summary,
            "strengths": _statements(parsed.get("strengths"), n),
            "concerns": _statements(parsed.get("concerns"), n),
            "actions": _statements(parsed.get("actions"), n, with_owner=True) if s.include_plan else [],
        }
        return TeacherDrafted(evidence=ev.evidence, teacher=teacher, fallback=False)

    @step
    async def parent_view(self, ev: TeacherDrafted) -> StopEvent:
        s = self._settings
        n, max_tokens = _LENGTH[s.length]
        name = ev.evidence["student"].get("fullName") or "the student"
        teacher_json = json.dumps(
            {k: ev.teacher[k] for k in ("summary", "concerns", "actions")}, ensure_ascii=False
        )
        prompt = (
            f"Evidence (each line starts with its ID):\n{facts_text(ev.evidence)}\n\n"
            f"Teacher's view of the report:\n{teacher_json}\n\n"
            f"Now write the PARENT view for {name}'s parents.\n"
            "Additional rules:\n"
            f"- strengths: up to {n} things the child does well.\n"
            f"- focus: up to {n} areas.\n"
            f"- {_LANGUAGE[s.language]}"
        )
        try:
            reply = await self._agent.call_llm(
                [
                    {"role": "system", "content": self._agent.skill("report-parent-view")},
                    {"role": "user", "content": prompt},
                ],
                max_tokens=max_tokens,
            )
            parsed = _extract_json(reply)
        except Exception:
            parsed = None
        headline = _statement(parsed.get("headline")) if parsed else None
        if parsed and headline:
            parent = {
                "headline": headline,
                "strengths": _statements(parsed.get("strengths"), n),
                "focus": _statements(parsed.get("focus"), n),
                "home": _statements(parsed.get("home"), 3),
            }
            fallback = ev.fallback
        else:
            parent = json.loads(json.dumps(_EMPTY_PARENT))
            fallback = True

        draft = {"language": s.language, "teacher": ev.teacher, "parent": parent, "fallback": fallback}
        return StopEvent(
            result={
                "response": render_text(draft),
                "metrics": _metrics(ev.evidence),
                "evidence": ev.evidence,
                "draft": draft,
                "model": self._agent._llm_model,
            }
        )


def render_text(draft: dict) -> str:
    """Plain-text teacher view, kept for chat answers and older consumers."""
    teacher = draft["teacher"]
    lines = ["Summary", teacher["summary"]["text"]]
    for title, key in (("Strengths", "strengths"), ("Concerns", "concerns"), ("Next steps", "actions")):
        if teacher[key]:
            lines += ["", title] + [f"- {i['text']}" for i in teacher[key]]
    return "\n".join(lines)


class ReportAgent(BaseAgent):
    NAME = "report"
    TITLE = "Report Writing Assistant"
    DESCRIPTION = (
        "Drafts termly progress reports from the latest attendance, behaviour, "
        "mastery and exam data, ready for the teacher to review and approve."
    )
    DUTIES = [
        "Capture an evidence snapshot across all domains for a student",
        "Draft a teacher view and a plain-language parent view, citing the evidence",
        "Plan next-term interventions from next target standards",
    ]
    ICON = "FileText"
    SETTINGS = ReportSettings

    async def run(
        self,
        student_id: str,
        observations: list[Observation] | None = None,
    ) -> dict:
        workflow = _ReportWorkflow(
            self,
            self.current_settings(),
            InsightAgent.current_settings(),
            observations or [],
            timeout=900,
        )
        return await workflow.run(student_id=student_id)
