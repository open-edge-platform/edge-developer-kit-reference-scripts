#!/usr/bin/env python3
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""MCP Server for EduAgent mastery data.

Queries the Payload CMS SQLite database (frontend/db.sqlite) directly.
Reads the 'mastery_assessments' table (holistic mastery levels) and the
'curriculum_standards' table (learning standard ladder) to compute
per-student mastery.

Levels (L1-L6) represent increasing mastery:
  L1  Recognise / recall basic facts
  L2  Understand / explain concepts
  L3  Apply knowledge in simple contexts
  L4  Analyse and solve routine problems
  L5  Evaluate and solve complex routine problems
  L6  Create / solve non-routine problems

Standard mastery statuses:
  Mastered         -- student's achieved level >= required level for this standard
  Next Target      -- this standard is exactly one level above current level
  Not Yet Achieved -- beyond the student's current reach

Usage:
    python mastery.py
    EDUAGENT_DB_PATH=/path/to/db.sqlite python mastery.py
"""

import asyncio
import json
import os
import pathlib
import re
import sqlite3
from collections import defaultdict

from fastmcp import FastMCP

# ---------------------------------------------------------------------------
# Database path resolution
# ---------------------------------------------------------------------------

_SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
_DEFAULT_DB = str(_SCRIPT_DIR.parent.parent / "frontend" / "db.sqlite")

HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", 5777))

mcp = FastMCP(
    "eduagent-mastery",
    instructions=(
        "Tools for querying student mastery in EduAgent using mastery assessment data. "
        "Call list_available_subjects to see what subjects have data. "
        "mastery_assessments stores holistic teacher-assigned levels (L1-L6). "
        "standard_records stores per-standard achievement status (Achieved / Not Achieved). "
        "Call execute_custom_query only when the above tools cannot satisfy the request. "
        "Levels range from L1 (basic) to L6 (advanced). "
        "Standard mastery status: Mastered / Next Target / Not Yet Achieved."
    ),
)


_ALLOWED_DB_SUFFIXES = {".sqlite", ".sqlite3", ".db"}


def _db_path() -> str:
    raw = os.environ.get("EDUAGENT_DB_PATH") or _DEFAULT_DB
    if "\x00" in raw:
        raise ValueError("Invalid EDUAGENT_DB_PATH.")
    # Resolve symlinks and '..' segments so the opened file is the one validated.
    resolved = pathlib.Path(raw).expanduser().resolve()
    if resolved.suffix.lower() not in _ALLOWED_DB_SUFFIXES:
        raise ValueError(
            f"EDUAGENT_DB_PATH must point to a SQLite file ({sorted(_ALLOWED_DB_SUFFIXES)})."
        )
    return str(resolved)


def _connect() -> sqlite3.Connection:
    """Open a read-only SQLite connection."""
    path = pathlib.Path(_db_path())
    if not path.is_file():
        raise FileNotFoundError(
            f"Database not found at '{path}'. "
            "Set EDUAGENT_DB_PATH or ensure the frontend server has run once."
        )
    # as_uri() percent-encodes '?' and '#' so the path cannot alter URI options.
    conn = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


# ---------------------------------------------------------------------------
# Column mapping (handles both camelCase and snake_case Payload column names)
# ---------------------------------------------------------------------------

ASSESSMENT_FIELDS = [
    "studentId",
    "fullName",
    "subject",
    "term",
    "examGrade",
    "overallLevel",
]

RECORD_FIELDS = [
    "studentId",
    "fullName",
    "subject",
    "term",
    "examGrade",
    "achievedLevel",
    "standardCode",
    "description",
    "status",
]

STANDARD_FIELDS = [
    "standardCode",
    "description",
    "level",
    "subject",
]

_MAX_ROWS = 500


def _camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _build_column_map(table: str, fields: list[str]) -> dict[str, str]:
    try:
        with _connect() as conn:
            db_cols = {
                row[1] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()
            }
    except Exception:
        return {}
    return {
        field: field if field in db_cols else _camel_to_snake(field)
        for field in fields
        if field in db_cols or _camel_to_snake(field) in db_cols
    }


ASSESSMENT_COL: dict[str, str] = _build_column_map(
    "mastery_assessments", ASSESSMENT_FIELDS
)
ASSESSMENT_COL_REV: dict[str, str] = {v: k for k, v in ASSESSMENT_COL.items()}
RECORD_COL: dict[str, str] = _build_column_map("standard_records", RECORD_FIELDS)
RECORD_COL_REV: dict[str, str] = {v: k for k, v in RECORD_COL.items()}
STANDARD_COL: dict[str, str] = _build_column_map("curriculum_standards", STANDARD_FIELDS)
STANDARD_COL_REV: dict[str, str] = {v: k for k, v in STANDARD_COL.items()}


def _row_to_assessment(row: sqlite3.Row) -> dict:
    return {
        ASSESSMENT_COL_REV[col]: val
        for col, val in dict(row).items()
        if col in ASSESSMENT_COL_REV
    }


def _row_to_standard_record(row: sqlite3.Row) -> dict:
    return {
        RECORD_COL_REV[col]: val
        for col, val in dict(row).items()
        if col in RECORD_COL_REV
    }


def _row_to_standard(row: sqlite3.Row) -> dict:
    return {
        STANDARD_COL_REV[col]: val
        for col, val in dict(row).items()
        if col in STANDARD_COL_REV
    }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def parse_level_num(level: str) -> int:
    """Extract the numeric part from a level string (e.g. 'L3' -> 3)."""
    m = re.search(r"\d+", level or "")
    return int(m.group()) if m else 0


def mastery_status(achieved_level_num: int, required_level_num: int) -> str:
    if achieved_level_num >= required_level_num:
        return "Mastered"
    if required_level_num == achieved_level_num + 1:
        return "Next Target"
    return "Not Yet Achieved"


def standards_for_subject(standards: list[dict], subject: str) -> list[dict]:
    """A subject's own standards if it has any, otherwise the general (subject-less) ones."""
    own = [s for s in standards if s.get("subject") and s["subject"] == subject]
    picked = own or [s for s in standards if not s.get("subject")]
    return sorted(picked, key=lambda s: _code_sort_key(s["standardCode"]))


def _code_sort_key(code: str) -> list:
    """Natural order, so '1.2.1' sorts before '1.10.1'."""
    return [
        (0, int(part), "") if part.isdigit() else (1, 0, part.lower())
        for part in re.split(r"(\d+)", code or "")
        if part
    ]


def compute_mastery(assessments: list[dict], standards: list[dict]) -> list[dict]:
    """Compute standard-level mastery for each assessment against the standards ladder.

    Each assessment is one teacher-assigned level per student x subject x term.
    Standard items are generated from the curriculum standards table (the subject's
    own standards, else the general ones) by comparing the student's overallLevel
    against each standard's required level.
    """
    results = []
    for assessment in assessments:
        achieved_level_num = parse_level_num(assessment["overallLevel"])

        standard_items = []
        for std in standards_for_subject(standards, assessment["subject"]):
            required_level_num = parse_level_num(std["level"])
            status = mastery_status(achieved_level_num, required_level_num)
            standard_items.append(
                {
                    "standardCode": std["standardCode"],
                    "description": std["description"],
                    "requiredLevel": std["level"],
                    "masteryStatus": status,
                }
            )

        mastered_count = sum(
            1 for s in standard_items if s["masteryStatus"] == "Mastered"
        )
        next_target = next(
            (s for s in standard_items if s["masteryStatus"] == "Next Target"), None
        )
        results.append(
            {
                "studentId": assessment["studentId"],
                "fullName": assessment["fullName"],
                "subject": assessment["subject"],
                "term": assessment.get("term", ""),
                "examGrade": assessment["examGrade"],
                "achievedLevel": assessment["overallLevel"],
                "achievedLevelNum": achieved_level_num,
                "standardItems": standard_items,
                "masteredCount": mastered_count,
                "totalCount": len(standard_items),
                "masteryRate": (
                    round(mastered_count / len(standard_items) * 100, 1)
                    if standard_items
                    else 0
                ),
                "nextTarget": next_target,
            }
        )

    results.sort(key=lambda x: x["achievedLevelNum"], reverse=True)
    return results


# ---------------------------------------------------------------------------
# Tool 1 - get_curriculum_standards
# ---------------------------------------------------------------------------


def _config_path() -> pathlib.Path:
    """config/subjects.yml at the repo root; override with SUBJECTS_CONFIG_PATH."""
    override = os.environ.get("SUBJECTS_CONFIG_PATH")
    return (
        pathlib.Path(override)
        if override
        else _SCRIPT_DIR.parent.parent / "config" / "subjects.yml"
    )


def _config_standards() -> tuple[list[dict], dict[str, list[dict]]]:
    """(default standards, per-subject standards) defined in config/subjects.yml."""
    try:
        import yaml

        data = yaml.safe_load(_config_path().read_text(encoding="utf-8")) or {}
    except Exception:
        return [], {}

    def parse(raw, subject: str) -> list[dict]:
        out = []
        for e in raw if isinstance(raw, list) else []:
            if not isinstance(e, dict):
                continue
            code = str(e.get("code", e.get("standardCode", ""))).strip()
            if code:
                out.append(
                    {
                        "standardCode": code,
                        "description": str(e.get("description", "")).strip(),
                        "level": str(e.get("level", "")).strip(),
                        "subject": subject,
                    }
                )
        return out

    per_subject: dict[str, list[dict]] = {}
    for entry in data.get("subjects") or []:
        if isinstance(entry, dict) and entry.get("name"):
            name = str(entry["name"]).strip()
            standards = parse(entry.get("standards"), name)
            if standards:
                per_subject[name] = standards
    return parse(data.get("default_standards"), ""), per_subject


def _query_standards() -> list[dict]:
    """Effective standards: a subject's teacher-edited list (database) wins over its list in
    config/subjects.yml; subject-less entries (config defaults, else database) are the fallback."""
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM curriculum_standards ORDER BY rowid"
        ).fetchall()
    db_standards = [_row_to_standard(r) for r in rows]
    defaults, config_by_subject = _config_standards()

    custom: dict[str, list[dict]] = defaultdict(list)
    for s in db_standards:
        if s.get("subject"):
            custom[s["subject"]].append(s)

    result = defaults or [s for s in db_standards if not s.get("subject")]
    for subject in [*config_by_subject, *(k for k in custom if k not in config_by_subject)]:
        result = [*result, *(custom.get(subject) or config_by_subject[subject])]
    return result


@mcp.tool()
async def get_curriculum_standards() -> str:
    """Get the full curriculum standards table that defines which standard codes
    belong to which level.

    Returns a list of { standardCode, description, level, subject }. An empty subject
    means a general standard, used by subjects that have no standards of their own.
    """
    standards = await asyncio.to_thread(_query_standards)
    return json.dumps(standards, indent=2)


# ---------------------------------------------------------------------------
# Tool 2 - list_available_subjects
# ---------------------------------------------------------------------------


def _query_subjects() -> list[str]:
    subj_col = ASSESSMENT_COL.get("subject", "subject")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT DISTINCT {subj_col} FROM mastery_assessments ORDER BY {subj_col}"
        ).fetchall()
    return [row[0] for row in rows if row[0]]


@mcp.tool()
async def list_available_subjects() -> str:
    """List all subjects for which mastery assessment data has been recorded.

    Use this first to discover what subjects are available before querying
    subject-specific mastery data.
    """
    subjects = await asyncio.to_thread(_query_subjects)
    return json.dumps({"subjects": subjects, "count": len(subjects)}, indent=2)


# ---------------------------------------------------------------------------
# Tool 3 - get_student_mastery
# ---------------------------------------------------------------------------


def _query_student_assessments(student_id: str) -> list[dict]:
    sid_col = ASSESSMENT_COL.get("studentId", "student_id")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM mastery_assessments WHERE {sid_col} = ?",
            (student_id.strip(),),
        ).fetchall()
    return [_row_to_assessment(r) for r in rows]


@mcp.tool()
async def get_student_mastery(student_id: str) -> str:
    """Get full mastery details for a specific student across all their subjects.

    Based on the teacher-assigned holistic level in mastery_assessments.
    For each subject/term returns:
    - Achieved level and numeric value
    - Per-standard mastery status (Mastered / Next Target / Not Yet Achieved)
    - Mastered count, total standard count, mastery rate (%)
    - The immediate next target standard item

    Args:
        student_id: The student's ID string (e.g. 'STU-8901').
    """
    student_assessments, standards = await asyncio.gather(
        asyncio.to_thread(_query_student_assessments, student_id),
        asyncio.to_thread(_query_standards),
    )
    if not student_assessments:
        return json.dumps(
            {"error": f"No mastery assessments found for student '{student_id}'"}
        )
    results = compute_mastery(student_assessments, standards)
    # Strip standardItems (full standard breakdown) — too large for LLM context; keep summary only
    compact = [
        {
            "subject": r["subject"],
            "term": r.get("term", ""),
            "examGrade": r["examGrade"],
            "achievedLevel": r["achievedLevel"],
            "masteredCount": r["masteredCount"],
            "totalCount": r["totalCount"],
            "masteryRate": r["masteryRate"],
            "nextTarget": r["nextTarget"],
        }
        for r in results
    ]
    return json.dumps({"student_id": student_id, "subjects": compact}, indent=2)


# ---------------------------------------------------------------------------
# Tool 4 - get_student_standard_records
# ---------------------------------------------------------------------------


def _query_student_standard_records(student_id: str) -> list[dict]:
    sid_col = RECORD_COL.get("studentId", "student_id")
    subj_col = RECORD_COL.get("subject", "subject")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM standard_records WHERE {sid_col} = ? ORDER BY {subj_col}",
            (student_id.strip(),),
        ).fetchall()
    return [_row_to_standard_record(r) for r in rows]


@mcp.tool()
async def get_student_standard_records(student_id: str) -> str:
    """Get individual standard-level records for a specific student from standard_records.

    Each record contains the explicit per-standard achievement status (Achieved / Not Achieved)
    as recorded by the teacher. More granular than get_student_mastery which uses the
    holistic level from mastery_assessments.

    Args:
        student_id: The student's ID string (e.g. 'STU-8901').
    """
    records = await asyncio.to_thread(_query_student_standard_records, student_id)
    if not records:
        return json.dumps(
            {"error": f"No standard records found for student '{student_id}'"}
        )
    return json.dumps(
        {"student_id": student_id, "count": len(records), "records": records}, indent=2
    )


# ---------------------------------------------------------------------------
# Tool 5 - get_class_mastery_summary
# ---------------------------------------------------------------------------


def _query_all_assessments(class_section: str = "", subject: str = "") -> list[dict]:
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM mastery_assessments").fetchall()
        ids: set[str] | None = None
        if class_section.strip():
            cols = {row[1] for row in conn.execute("PRAGMA table_info(students)").fetchall()}
            sid = "student_id" if "student_id" in cols else "studentId"
            sec = "class_section" if "class_section" in cols else "classSection"
            ids = {
                r[0]
                for r in conn.execute(
                    f"SELECT {sid} FROM students WHERE {sec} = ?", (class_section.strip(),)
                ).fetchall()
            }
    result = [_row_to_assessment(r) for r in rows]
    if ids is not None:
        result = [a for a in result if a.get("studentId") in ids]
    if subject.strip():
        result = [a for a in result if (a.get("subject") or "").lower() == subject.strip().lower()]
    return result


@mcp.tool()
async def get_class_mastery_summary(class_section: str = "", subject: str = "") -> str:
    """Get a mastery summary for the entire class.

    Returns each student's achieved level, mastery rate, and next target,
    sorted from highest to lowest level. Also includes class-wide statistics
    and level distribution.

    Args:
        class_section: Optional class section (e.g. '4A'); empty = every student.
        subject: Optional subject name to limit to; empty = all subjects.
    """
    assessments, standards = await asyncio.gather(
        asyncio.to_thread(_query_all_assessments, class_section, subject),
        asyncio.to_thread(_query_standards),
    )
    if not assessments:
        return json.dumps({"error": "No mastery assessments found"})

    all_results = compute_mastery(assessments, standards)

    # Keep the highest level per student across subjects
    by_student: dict[str, dict] = {}
    for r in all_results:
        sid = r["studentId"]
        if (
            sid not in by_student
            or r["achievedLevelNum"] > by_student[sid]["achievedLevelNum"]
        ):
            by_student[sid] = r

    students = sorted(
        by_student.values(), key=lambda x: x["achievedLevelNum"], reverse=True
    )

    level_distribution: dict[str, int] = defaultdict(int)
    for s in students:
        level_distribution[s["achievedLevel"]] += 1

    level_nums = [s["achievedLevelNum"] for s in students]
    class_avg_level = round(sum(level_nums) / len(level_nums), 2) if level_nums else 0

    summary = [
        {
            "studentId": s["studentId"],
            "fullName": s["fullName"],
            "subject": s["subject"],
            "achievedLevel": s["achievedLevel"],
            "masteredCount": s["masteredCount"],
            "totalCount": s["totalCount"],
            "masteryRate": s["masteryRate"],
            "nextTarget": s["nextTarget"],
        }
        for s in students
    ]

    return json.dumps(
        {
            "class_average_level": class_avg_level,
            "level_distribution": dict(sorted(level_distribution.items())),
            "student_count": len(students),
            "students": summary,
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 6 - get_students_by_level
# ---------------------------------------------------------------------------


def _query_assessments_by_level(level: str) -> list[dict]:
    level_col = ASSESSMENT_COL.get("overallLevel", "overall_level")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM mastery_assessments WHERE UPPER({level_col}) = UPPER(?)",
            (level.strip(),),
        ).fetchall()
    return [_row_to_assessment(r) for r in rows]


@mcp.tool()
async def get_students_by_level(level: str) -> str:
    """Get all students who have achieved a specific level.

    Args:
        level: Level string, e.g. 'L1', 'L2', ..., 'L6'.
    """
    assessments, standards = await asyncio.gather(
        asyncio.to_thread(_query_assessments_by_level, level),
        asyncio.to_thread(_query_standards),
    )
    all_results = compute_mastery(assessments, standards)

    matches = [
        {
            "studentId": r["studentId"],
            "fullName": r["fullName"],
            "subject": r["subject"],
            "examGrade": r["examGrade"],
            "masteredCount": r["masteredCount"],
            "totalCount": r["totalCount"],
            "masteryRate": r["masteryRate"],
        }
        for r in all_results
    ]

    return json.dumps(
        {"level": level.upper(), "count": len(matches), "students": matches},
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 7 - get_subject_mastery_summary
# ---------------------------------------------------------------------------


def _query_subject_assessments(subject: str) -> list[dict]:
    subj_col = ASSESSMENT_COL.get("subject", "subject")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM mastery_assessments WHERE LOWER({subj_col}) = LOWER(?)",
            (subject.strip(),),
        ).fetchall()
    return [_row_to_assessment(r) for r in rows]


@mcp.tool()
async def get_subject_mastery_summary(subject: str) -> str:
    """Get mastery results for all students in a specific subject.

    Args:
        subject: Subject name as stored in mastery assessments (e.g. 'Mathematics').
                 Use list_available_subjects to see valid values.
    """
    subject_assessments, standards = await asyncio.gather(
        asyncio.to_thread(_query_subject_assessments, subject),
        asyncio.to_thread(_query_standards),
    )
    if not subject_assessments:
        subjects = await asyncio.to_thread(_query_subjects)
        return json.dumps(
            {
                "error": f"No assessments for subject '{subject}'",
                "available_subjects": subjects,
            }
        )
    results = compute_mastery(subject_assessments, standards)
    return json.dumps(
        {"subject": subject, "student_count": len(results), "students": results},
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 8 - get_next_targets_for_class
# ---------------------------------------------------------------------------


@mcp.tool()
async def get_next_targets_for_class() -> str:
    """Get every student's immediate next target standard item (the standard that is one
    level above their current achievement).

    Useful for planning targeted instruction. Students at L6 will have no next target.
    """
    assessments, standards = await asyncio.gather(
        asyncio.to_thread(_query_all_assessments),
        asyncio.to_thread(_query_standards),
    )
    if not assessments:
        return json.dumps({"error": "No mastery assessments found"})

    all_results = compute_mastery(assessments, standards)

    next_targets = []
    no_target = []
    for r in all_results:
        if r["nextTarget"]:
            next_targets.append(
                {
                    "studentId": r["studentId"],
                    "fullName": r["fullName"],
                    "subject": r["subject"],
                    "currentLevel": r["achievedLevel"],
                    "nextTarget": r["nextTarget"],
                }
            )
        else:
            no_target.append(
                {
                    "studentId": r["studentId"],
                    "fullName": r["fullName"],
                    "subject": r["subject"],
                    "currentLevel": r["achievedLevel"],
                    "note": "At highest level or no further standards defined",
                }
            )

    return json.dumps(
        {
            "students_with_next_target": next_targets,
            "students_at_ceiling": no_target,
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 9 - get_standard_mastery_breakdown
# ---------------------------------------------------------------------------


def _query_standard_records(standard_code: str) -> list[dict]:
    code_col = RECORD_COL.get("standardCode", "standard_code")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM standard_records WHERE {code_col} = ?",
            (standard_code.strip(),),
        ).fetchall()
    return [_row_to_standard_record(r) for r in rows]


@mcp.tool()
async def get_standard_mastery_breakdown(standard_code: str) -> str:
    """Get mastery status for a specific standard code across all students.

    Queries standard_records directly for explicit per-standard achievement status
    (Achieved / Not Achieved). Shows how many students have or have not
    achieved a particular standard.

    Args:
        standard_code: The standard code string (e.g. '1.3.1').
    """
    records, standards = await asyncio.gather(
        asyncio.to_thread(_query_standard_records, standard_code),
        asyncio.to_thread(_query_standards),
    )

    if not records:
        standard_codes = sorted({d["standardCode"] for d in standards})
        return json.dumps(
            {
                "error": f"Standard code '{standard_code}' not found",
                "available_standard_codes": standard_codes,
            }
        )

    status_groups: dict[str, list[dict]] = defaultdict(list)
    for r in records:
        status_groups[r.get("status", "Unknown")].append(
            {
                "studentId": r["studentId"],
                "fullName": r["fullName"],
                "subject": r["subject"],
                "term": r.get("term", ""),
                "achievedLevel": r.get("achievedLevel", ""),
            }
        )

    standard_entry = next(
        (d for d in standards if d["standardCode"] == standard_code), None
    )
    return json.dumps(
        {
            "standard_code": standard_code,
            "description": (
                standard_entry.get("description", "") if standard_entry else ""
            ),
            "required_level": standard_entry.get("level", "") if standard_entry else "",
            "achieved": status_groups.get("Achieved", []),
            "not_achieved": status_groups.get("Not Achieved", []),
            "counts": {
                "achieved": len(status_groups.get("Achieved", [])),
                "not_achieved": len(status_groups.get("Not Achieved", [])),
            },
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 10 - execute_custom_query
# ---------------------------------------------------------------------------


def _execute_custom_query(sql: str) -> list[dict] | str:
    clean = sql.strip().rstrip(";")
    if not re.match(r"^\s*SELECT\b", clean, re.IGNORECASE):
        return "Error: only SELECT statements are permitted."
    try:
        with _connect() as conn:
            rows = conn.execute(clean).fetchmany(_MAX_ROWS)
        if not rows:
            return "Query executed successfully but returned no rows."
        result = [dict(r) for r in rows]
        if len(result) == _MAX_ROWS:
            result.append(
                {
                    "_note": (
                        f"Result capped at {_MAX_ROWS} rows. "
                        "Refine the query with a WHERE or LIMIT clause."
                    )
                }
            )
        return result
    except sqlite3.Error as exc:
        return f"SQL error: {exc}"


@mcp.tool()
async def execute_custom_query(sql: str = "") -> str:
    """Execute a custom read-only SQL SELECT query against the mastery tables.

    Use this only when the above tools cannot satisfy the request — for example:
    multi-field filters, aggregations, custom sorting, or cross-table JOINs.

    Only SELECT statements are permitted. Results are capped at 500 rows.

    Schema — table 'mastery_assessments':
      student_id        TEXT
      full_name         TEXT
      subject           TEXT
      term              TEXT   'Term 1' | 'Term 2'
      exam_grade        TEXT
      overall_level     TEXT   L1–L6  (holistic teacher assessment)

    Schema — table 'standard_records':
      student_id        TEXT
      full_name         TEXT
      subject           TEXT
      term              TEXT
      exam_grade        TEXT
      achieved_level    TEXT
      standard_code     TEXT
      description       TEXT
      status            TEXT   Achieved | Not Achieved

    Schema — table 'curriculum_standards':
      standard_code     TEXT
      description       TEXT
      level             TEXT   L1–L6
      subject           TEXT   empty = general standard shared by subjects without their own

    (Run execute_custom_query("PRAGMA table_info(mastery_assessments)") to see exact column names.)

    Args:
        sql: A valid SQLite SELECT statement.

    Example queries:
      SELECT student_id, subject, overall_level FROM mastery_assessments WHERE overall_level = 'L5'
      SELECT standard_code, COUNT(*) AS achieved FROM standard_records WHERE status = 'Achieved' GROUP BY standard_code
      SELECT a.student_id, a.overall_level, r.standard_code, r.status
        FROM mastery_assessments a JOIN standard_records r ON a.student_id = r.student_id AND a.subject = r.subject
      PRAGMA table_info(standard_records)
    """
    if not sql or not sql.strip():
        return json.dumps({"error": "Supply a SQL SELECT query."})

    stripped = sql.strip().upper()
    if not (stripped.startswith("SELECT") or stripped.startswith("PRAGMA")):
        return json.dumps(
            {"error": "Only SELECT (and PRAGMA) statements are permitted."}
        )

    result = await asyncio.to_thread(_execute_custom_query, sql)
    if isinstance(result, str):
        return json.dumps(
            {"error": result}
            if result.startswith(("Error", "SQL error"))
            else {"message": result}
        )
    return json.dumps({"count": len(result), "rows": result}, indent=2)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    missing = [
        t
        for t, m in [
            ("mastery_assessments", ASSESSMENT_COL),
            ("standard_records", RECORD_COL),
            ("curriculum_standards", STANDARD_COL),
        ]
        if not m
    ]
    if missing:
        print(f"WARNING: Could not read table(s) {missing} from {_db_path()}")
        print("         Start the frontend server once to initialise the database.")
    else:
        print(f"Assessment columns : {ASSESSMENT_COL}")
        print(f"Record columns     : {RECORD_COL}")
        print(f"Standard columns   : {STANDARD_COL}")
    print(f"Database : {_db_path()}")
    print(f"MCP server at http://{HOST}:{PORT}/mcp")
    mcp.run(transport="http", host=HOST, port=PORT)
