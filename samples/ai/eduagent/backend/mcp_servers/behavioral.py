#!/usr/bin/env python3
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""MCP Server for EduAgent behavioral data.

Queries the Payload CMS SQLite database (frontend/db.sqlite) directly.

Ratings are on a 1-4 scale:
  1 = Needs Support  |  2 = Developing  |  3 = Consistent  |  4 = Exemplary

Usage:
    python behavioral.py
    EDUAGENT_DB_PATH=/path/to/db.sqlite python behavioral.py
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
PORT = int(os.getenv("PORT", 5776))

mcp = FastMCP(
    "eduagent-behavioral",
    instructions=(
        "Tools for querying student behavioral ratings (participation, collaboration, "
        "discipline, responsibility) stored in EduAgent. "
        "Call list_available_weeks to see what data exists. "
        "Call get_student_behavioral_summary or get_student_weekly_trend for per-student data. "
        "Call execute_custom_query only when the above tools cannot satisfy the request. "
        "Ratings are 1-4: 1=Needs Support, 2=Developing, 3=Consistent, 4=Exemplary."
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

BEHAVIORAL_FIELDS = [
    "studentId",
    "weekKey",
    "participation",
    "collaboration",
    "discipline",
    "responsibility",
]

_MAX_ROWS = 500


def _camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _build_column_map() -> dict[str, str]:
    try:
        with _connect() as conn:
            db_cols = {
                row[1]
                for row in conn.execute("PRAGMA table_info(behavioral)").fetchall()
            }
    except Exception:
        return {}
    return {
        field: field if field in db_cols else _camel_to_snake(field)
        for field in BEHAVIORAL_FIELDS
        if field in db_cols or _camel_to_snake(field) in db_cols
    }


FIELD_TO_COL: dict[str, str] = _build_column_map()
COL_TO_FIELD: dict[str, str] = {v: k for k, v in FIELD_TO_COL.items()}


def _row_to_rating(row: sqlite3.Row) -> dict:
    result = {
        COL_TO_FIELD[col]: val for col, val in dict(row).items() if col in COL_TO_FIELD
    }
    for key in ("participation", "collaboration", "discipline", "responsibility"):
        if key in result:
            result[key] = int(result[key] or 0)
    return result


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def rating_label(avg: float) -> str:
    v = round(avg)
    if v >= 4:
        return "Exemplary"
    if v >= 3:
        return "Consistent"
    if v >= 2:
        return "Developing"
    return "Needs Support"


def _summarize_rows(rows: list[dict]) -> dict:
    """Compute per-category averages and overall label from rating rows."""
    if not rows:
        return {}
    n = len(rows)
    p_avg = round(sum(r["participation"] for r in rows) / n)
    c_avg = round(sum(r["collaboration"] for r in rows) / n)
    d_avg = round(sum(r["discipline"] for r in rows) / n)
    r_avg = round(sum(r["responsibility"] for r in rows) / n)
    overall = round((p_avg + c_avg + d_avg + r_avg) / 4)
    return {
        "participation_avg": p_avg,
        "collaboration_avg": c_avg,
        "discipline_avg": d_avg,
        "responsibility_avg": r_avg,
        "overall_avg": overall,
        "label": rating_label(overall),
        "weeks_recorded": n,
    }


# ---------------------------------------------------------------------------
# Tool 1 — list_available_weeks
# ---------------------------------------------------------------------------


def _query_available_weeks() -> list[str]:
    wk_col = FIELD_TO_COL.get("weekKey", "week_key")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT DISTINCT {wk_col} FROM behavioral ORDER BY {wk_col}"
        ).fetchall()
    return [row[0] for row in rows if row[0]]


@mcp.tool()
async def list_available_weeks() -> str:
    """List all weeks for which behavioral data has been recorded, in chronological order.

    Returns a list of ISO week keys in the format 'YYYY-Www' (e.g. '2026-W02').
    Use this first to discover what data exists before calling other tools.
    """
    weeks = await asyncio.to_thread(_query_available_weeks)
    return json.dumps({"weeks": weeks, "count": len(weeks)}, indent=2)


# ---------------------------------------------------------------------------
# Tool 2 — get_week_behavioral
# ---------------------------------------------------------------------------


def _query_week_behavioral(week_key: str) -> list[dict] | None:
    wk_col = FIELD_TO_COL.get("weekKey", "week_key")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM behavioral WHERE {wk_col} = ?", (week_key,)
        ).fetchall()
    if not rows:
        return None
    return [_row_to_rating(r) for r in rows]


@mcp.tool()
async def get_week_behavioral(week_key: str) -> str:
    """Get all students' behavioral ratings for a specific week.

    Returns a list of rating objects, one per student, each containing studentId,
    weekKey, and the four category scores.

    Args:
        week_key: ISO week key in the format 'YYYY-Www', e.g. '2026-W02'.
                  Use list_available_weeks to see valid values.
    """
    rows = await asyncio.to_thread(_query_week_behavioral, week_key)
    if rows is None:
        weeks = await asyncio.to_thread(_query_available_weeks)
        return json.dumps(
            {"error": f"No data for week '{week_key}'", "available_weeks": weeks}
        )
    return json.dumps(
        {"week_key": week_key, "count": len(rows), "ratings": rows}, indent=2
    )


# ---------------------------------------------------------------------------
# Tool 3 — get_student_behavioral_summary
# ---------------------------------------------------------------------------


def _query_student_ratings(student_id: str) -> list[dict]:
    sid_col = FIELD_TO_COL.get("studentId", "student_id")
    wk_col = FIELD_TO_COL.get("weekKey", "week_key")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM behavioral WHERE {sid_col} = ? ORDER BY {wk_col}",
            (student_id.strip(),),
        ).fetchall()
    return [_row_to_rating(r) for r in rows]


@mcp.tool()
async def get_student_behavioral_summary(student_id: str) -> str:
    """Get the behavioral summary for a specific student averaged across all recorded weeks.

    Returns per-category averages, overall average (1-4), label, and weeks recorded.

    Args:
        student_id: The student's ID string (e.g. 'STU-8901').
    """
    rows = await asyncio.to_thread(_query_student_ratings, student_id)
    if not rows:
        return json.dumps(
            {"error": f"No behavioral data found for student '{student_id}'"}
        )
    return json.dumps({"student_id": student_id, **_summarize_rows(rows)}, indent=2)


# ---------------------------------------------------------------------------
# Tool 4 — get_student_weekly_trend
# ---------------------------------------------------------------------------


@mcp.tool()
async def get_student_weekly_trend(student_id: str) -> str:
    """Get week-by-week behavioral ratings for a specific student, sorted chronologically.

    Each entry includes the week key, all four category ratings, the week average,
    and the corresponding label. Useful for tracking behavioral progress over time.

    Args:
        student_id: The student's ID string (e.g. 'STU-8901').
    """
    rows = await asyncio.to_thread(_query_student_ratings, student_id)
    if not rows:
        return json.dumps(
            {"error": f"No behavioral data found for student '{student_id}'"}
        )
    # Limit to the most recent 12 weeks to stay within LLM context limits
    recent = rows[-12:]
    trend = []
    for r in recent:
        week_avg = (
            r["participation"]
            + r["collaboration"]
            + r["discipline"]
            + r["responsibility"]
        ) / 4
        trend.append(
            {
                "week_key": r["weekKey"],
                "participation": r["participation"],
                "collaboration": r["collaboration"],
                "discipline": r["discipline"],
                "responsibility": r["responsibility"],
                "week_avg": round(week_avg, 2),
                "label": rating_label(week_avg),
            }
        )
    return json.dumps({"student_id": student_id, "trend": trend}, indent=2)


# ---------------------------------------------------------------------------
# Tool 5 — compare_students_behavior
# ---------------------------------------------------------------------------


def _query_students_ratings(student_ids: list[str]) -> dict[str, list[dict]]:
    sid_col = FIELD_TO_COL.get("studentId", "student_id")
    placeholders = ",".join("?" * len(student_ids))
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM behavioral WHERE {sid_col} IN ({placeholders})",
            student_ids,
        ).fetchall()
    by_student: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        d = _row_to_rating(r)
        by_student[d["studentId"]].append(d)
    return dict(by_student)


@mcp.tool()
async def compare_students_behavior(student_ids: list[str]) -> str:
    """Compare behavioral summaries across multiple students side by side.

    Returns a list of per-student summaries sorted by overall average (highest first).

    Args:
        student_ids: List of student ID strings to compare, e.g. ['STU-8901', 'STU-8902'].
    """
    by_student = await asyncio.to_thread(_query_students_ratings, student_ids)
    results = []
    for sid in student_ids:
        rows = by_student.get(sid, [])
        if rows:
            results.append({"student_id": sid, **_summarize_rows(rows)})
        else:
            results.append({"student_id": sid, "error": "No data found"})
    results.sort(key=lambda x: x.get("overall_avg", -1), reverse=True)
    return json.dumps(results, indent=2)


# ---------------------------------------------------------------------------
# Tool 6 — get_class_behavioral_summary
# ---------------------------------------------------------------------------


def _query_class_ratings(class_section: str = "") -> list[tuple[str, list[dict]]]:
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM behavioral").fetchall()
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
    by_student: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        d = _row_to_rating(r)
        if ids is not None and d["studentId"] not in ids:
            continue
        by_student[d["studentId"]].append(d)
    return list(by_student.items())


@mcp.tool()
async def get_class_behavioral_summary(class_section: str = "") -> str:
    """Get a behavioral summary for the entire class.

    Returns each student's overall average and label (sorted highest to lowest),
    class-wide average, label distribution, and total student count.

    Args:
        class_section: Optional class section (e.g. '4A'); empty = every student.
    """
    items = await asyncio.to_thread(_query_class_ratings, class_section)
    student_summaries = []
    for sid, rows in items:
        student_summaries.append({"student_id": sid, **_summarize_rows(rows)})
    student_summaries.sort(key=lambda x: x.get("overall_avg", 0), reverse=True)

    if student_summaries:
        overalls = [s["overall_avg"] for s in student_summaries if "overall_avg" in s]
        class_avg = round(sum(overalls) / len(overalls), 2)
        label_counts: dict[str, int] = {}
        for s in student_summaries:
            lbl = s.get("label", "Unknown")
            label_counts[lbl] = label_counts.get(lbl, 0) + 1
    else:
        class_avg = 0.0
        label_counts = {}

    return json.dumps(
        {
            "class_average": class_avg,
            "class_label": rating_label(class_avg),
            "label_distribution": label_counts,
            "student_count": len(student_summaries),
            "students": student_summaries,
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 7 — execute_custom_query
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
    """Execute a custom read-only SQL SELECT query against the behavioral table.

    Use this only when the above tools cannot satisfy the request — for example:
    multi-field filters, aggregations, custom sorting, or cross-column conditions.

    Only SELECT statements are permitted. Results are capped at 500 rows.

    Schema — table 'behavioral':
      student_id      TEXT
      week_key        TEXT   ISO week key, e.g. '2026-W03'
      participation   INTEGER  1-4
      collaboration   INTEGER  1-4
      discipline      INTEGER  1-4
      responsibility  INTEGER  1-4

    (Run execute_custom_query("PRAGMA table_info(behavioral)") to see the exact
    column names used in your database.)

    Args:
        sql: A valid SQLite SELECT statement.

    Example queries:
      SELECT student_id, week_key, participation FROM behavioral WHERE participation = 4
      SELECT student_id, AVG(participation) AS avg_p FROM behavioral GROUP BY student_id
      SELECT week_key, COUNT(*) AS entries FROM behavioral GROUP BY week_key ORDER BY week_key
      PRAGMA table_info(behavioral)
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
    if not FIELD_TO_COL:
        print(f"WARNING: Could not read 'behavioral' table from {_db_path()}")
        print("         Start the frontend server once to initialise the database.")
    else:
        print(f"Column map: {FIELD_TO_COL}")
    print(f"Database : {_db_path()}")
    print(f"MCP server at http://{HOST}:{PORT}/mcp")
    mcp.run(transport="http", host=HOST, port=PORT)
