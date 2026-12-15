#!/usr/bin/env python3
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""MCP Server for EduAgent attendance data.

Queries the Payload CMS SQLite database (frontend/db.sqlite) directly.

Attendance statuses:
  Present | Late | Late With Excuse | Absence With Excuse | Absent

For rate calculations, Present / Late / Late With Excuse count as attended.

Usage:
    python attendance.py
    EDUAGENT_DB_PATH=/path/to/db.sqlite python attendance.py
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
PORT = int(os.getenv("PORT", 5775))

mcp = FastMCP(
    "eduagent-attendance",
    instructions=(
        "Tools for querying student attendance records in EduAgent. "
        "Call list_recorded_dates to see what data exists. "
        "Call get_student_attendance_summary for per-student data. "
        "Call execute_custom_query only when the above tools cannot satisfy the request. "
        "Records are grouped by date (YYYY-MM-DD). "
        "Statuses: Present, Late, Late With Excuse, Absence With Excuse, Absent. "
        "Present / Late / Late With Excuse count as attended for rate calculations."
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

ATTENDANCE_FIELDS = [
    "studentId",
    "fullName",
    "dateStr",
    "status",
    "excuseReason",
]

_MAX_ROWS = 500


def _camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _build_column_map() -> dict[str, str]:
    try:
        with _connect() as conn:
            db_cols = {
                row[1]
                for row in conn.execute("PRAGMA table_info(attendance)").fetchall()
            }
    except Exception:
        return {}
    return {
        field: field if field in db_cols else _camel_to_snake(field)
        for field in ATTENDANCE_FIELDS
        if field in db_cols or _camel_to_snake(field) in db_cols
    }


FIELD_TO_COL: dict[str, str] = _build_column_map()
COL_TO_FIELD: dict[str, str] = {v: k for k, v in FIELD_TO_COL.items()}


def _row_to_record(row: sqlite3.Row) -> dict:
    result = {
        COL_TO_FIELD[col]: val for col, val in dict(row).items() if col in COL_TO_FIELD
    }
    result.setdefault("fullName", "")
    result.setdefault("excuseReason", "")
    return result


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

ATTENDED_STATUSES = {"Present", "Late", "Late With Excuse"}


def is_attended(status: str) -> bool:
    return status in ATTENDED_STATUSES


def attendance_rate(attended: int, total: int) -> float | None:
    if total == 0:
        return None
    return round(attended / total * 100, 1)


def rate_label(rate: float | None) -> str:
    if rate is None:
        return "No data"
    if rate >= 90:
        return "Good Standing"
    if rate >= 75:
        return "At Risk"
    return "Critical"


# ---------------------------------------------------------------------------
# Tool 1 — list_recorded_dates
# ---------------------------------------------------------------------------


def _query_recorded_dates() -> list[str]:
    dt_col = FIELD_TO_COL.get("dateStr", "date_str")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT DISTINCT {dt_col} FROM attendance ORDER BY {dt_col}"
        ).fetchall()
    return [row[0] for row in rows if row[0]]


@mcp.tool()
async def list_recorded_dates() -> str:
    """List all dates for which attendance has been recorded, in chronological order.

    Returns a list of date strings in 'YYYY-MM-DD' format.
    Use this first to discover what data exists before calling other tools.
    """
    dates = await asyncio.to_thread(_query_recorded_dates)
    return json.dumps({"dates": dates, "count": len(dates)}, indent=2)


# ---------------------------------------------------------------------------
# Tool 2 — get_attendance_for_date
# ---------------------------------------------------------------------------


def _query_date_records(date_str: str) -> list[dict] | None:
    dt_col = FIELD_TO_COL.get("dateStr", "date_str")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM attendance WHERE {dt_col} = ?", (date_str,)
        ).fetchall()
    if not rows:
        return None
    return [_row_to_record(r) for r in rows]


@mcp.tool()
async def get_attendance_for_date(date_str: str) -> str:
    """Get all student attendance records for a specific date.

    Args:
        date_str: Date in 'YYYY-MM-DD' format (e.g. '2026-03-15').
                  Use list_recorded_dates to see valid values.

    Returns a list of { studentId, fullName, status, excuseReason } records.
    """
    records = await asyncio.to_thread(_query_date_records, date_str)
    if records is None:
        dates = await asyncio.to_thread(_query_recorded_dates)
        return json.dumps(
            {"error": f"No attendance data for '{date_str}'", "available_dates": dates}
        )
    return json.dumps(
        {"date": date_str, "count": len(records), "records": records}, indent=2
    )


# ---------------------------------------------------------------------------
# Tool 3 — get_student_attendance_summary
# ---------------------------------------------------------------------------


def _query_student_records(student_id: str) -> list[dict]:
    sid_col = FIELD_TO_COL.get("studentId", "student_id")
    dt_col = FIELD_TO_COL.get("dateStr", "date_str")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM attendance WHERE {sid_col} = ? ORDER BY {dt_col}",
            (student_id.strip(),),
        ).fetchall()
    return [_row_to_record(r) for r in rows]


@mcp.tool()
async def get_student_attendance_summary(student_id: str) -> str:
    """Get a full attendance summary for a specific student across all recorded dates.

    Returns:
    - Total days recorded, attended, absent
    - Attendance rate (%) and standing label (Good Standing / At Risk / Critical)
    - Breakdown by status (how many Present, Late, etc.)
    - List of absent and excused dates

    Args:
        student_id: The student's ID string (e.g. 'STU-8901').
    """
    records = await asyncio.to_thread(_query_student_records, student_id)
    if not records:
        return json.dumps(
            {"error": f"No attendance data found for student '{student_id}'"}
        )

    total = len(records)
    attended = 0
    status_counts: dict[str, int] = defaultdict(int)
    absent_dates: list[str] = []
    excused_dates: list[str] = []

    for rec in records:
        status = rec.get("status", "")
        status_counts[status] += 1
        if is_attended(status):
            attended += 1
        elif status == "Absence With Excuse":
            excused_dates.append(rec["dateStr"])
        else:
            absent_dates.append(rec["dateStr"])

    rate = attendance_rate(attended, total)
    return json.dumps(
        {
            "student_id": student_id,
            "total_days": total,
            "attended_days": attended,
            "absent_days": total - attended,
            "attendance_rate": rate,
            "standing": rate_label(rate),
            "status_breakdown": dict(status_counts),
            "absent_dates": absent_dates,
            "excused_dates": excused_dates,
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 4 — get_student_attendance_by_month
# ---------------------------------------------------------------------------


@mcp.tool()
async def get_student_attendance_by_month(student_id: str) -> str:
    """Get month-by-month attendance breakdown for a specific student.

    Each month entry includes total days, attended days, and attendance rate.
    Sorted chronologically.

    Args:
        student_id: The student's ID string (e.g. 'STU-8901').
    """
    records = await asyncio.to_thread(_query_student_records, student_id)
    if not records:
        return json.dumps(
            {"error": f"No attendance data found for student '{student_id}'"}
        )

    monthly: dict[str, dict] = defaultdict(lambda: {"total": 0, "attended": 0})
    for rec in records:
        month_key = rec["dateStr"][:7]
        monthly[month_key]["total"] += 1
        if is_attended(rec.get("status", "")):
            monthly[month_key]["attended"] += 1

    trend = [
        {
            "month": mk,
            "total_days": v["total"],
            "attended_days": v["attended"],
            "attendance_rate": attendance_rate(v["attended"], v["total"]),
        }
        for mk, v in sorted(monthly.items())
    ]
    return json.dumps({"student_id": student_id, "monthly_trend": trend}, indent=2)


# ---------------------------------------------------------------------------
# Tool 5 — get_class_attendance_summary
# ---------------------------------------------------------------------------


def _query_all_records() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM attendance").fetchall()
    return [_row_to_record(r) for r in rows]


def _section_student_ids(section: str) -> set[str]:
    with _connect() as conn:
        cols = {row[1] for row in conn.execute("PRAGMA table_info(students)").fetchall()}
        sid = "student_id" if "student_id" in cols else "studentId"
        sec = "class_section" if "class_section" in cols else "classSection"
        rows = conn.execute(
            f"SELECT {sid} FROM students WHERE {sec} = ?", (section.strip(),)
        ).fetchall()
    return {r[0] for r in rows}


@mcp.tool()
async def get_class_attendance_summary(class_section: str = "") -> str:
    """Get an attendance summary for the entire class.

    Returns each student's attendance rate and standing, sorted by rate (lowest
    first) to highlight at-risk students, plus class-wide averages and distribution.

    Args:
        class_section: Optional class section (e.g. '4A') to limit the
                       summary to; empty = every student.
    """
    all_records = await asyncio.to_thread(_query_all_records)
    if class_section.strip():
        ids = await asyncio.to_thread(_section_student_ids, class_section)
        all_records = [r for r in all_records if r.get("studentId") in ids]
    if not all_records:
        return json.dumps({"error": "No attendance data found"})

    by_student: dict[str, dict] = defaultdict(
        lambda: {"total": 0, "attended": 0, "name": ""}
    )
    for rec in all_records:
        sid = rec["studentId"]
        by_student[sid]["total"] += 1
        by_student[sid]["name"] = rec.get("fullName", sid)
        if is_attended(rec.get("status", "")):
            by_student[sid]["attended"] += 1

    students = []
    for sid, v in by_student.items():
        rate = attendance_rate(v["attended"], v["total"])
        students.append(
            {
                "student_id": sid,
                "full_name": v["name"],
                "total_days": v["total"],
                "attended_days": v["attended"],
                "attendance_rate": rate,
                "standing": rate_label(rate),
            }
        )
    students.sort(key=lambda x: (x["attendance_rate"] or 0))

    rates = [s["attendance_rate"] for s in students if s["attendance_rate"] is not None]
    class_avg = round(sum(rates) / len(rates), 1) if rates else None

    standing_counts: dict[str, int] = defaultdict(int)
    for s in students:
        standing_counts[s["standing"]] += 1

    return json.dumps(
        {
            "class_average_rate": class_avg,
            "class_standing": rate_label(class_avg),
            "standing_distribution": dict(standing_counts),
            "student_count": len(students),
            "students": students,
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 6 — get_date_range_attendance
# ---------------------------------------------------------------------------


def _query_date_range_records(start_date: str, end_date: str) -> list[dict]:
    dt_col = FIELD_TO_COL.get("dateStr", "date_str")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM attendance WHERE {dt_col} BETWEEN ? AND ? ORDER BY {dt_col}",
            (start_date, end_date),
        ).fetchall()
    return [_row_to_record(r) for r in rows]


@mcp.tool()
async def get_date_range_attendance(start_date: str, end_date: str) -> str:
    """Get attendance records for all students within a date range (inclusive).

    Args:
        start_date: Start date in 'YYYY-MM-DD' format (e.g. '2026-03-01').
        end_date:   End date in 'YYYY-MM-DD' format (e.g. '2026-03-31').
    """
    records = await asyncio.to_thread(_query_date_range_records, start_date, end_date)
    if not records:
        return json.dumps(
            {"error": f"No attendance data in range {start_date} to {end_date}"}
        )

    dates_included = sorted({rec["dateStr"] for rec in records})
    by_student: dict[str, dict] = defaultdict(
        lambda: {"total": 0, "attended": 0, "name": ""}
    )
    for rec in records:
        sid = rec["studentId"]
        by_student[sid]["total"] += 1
        by_student[sid]["name"] = rec.get("fullName", sid)
        if is_attended(rec.get("status", "")):
            by_student[sid]["attended"] += 1

    students = [
        {
            "student_id": sid,
            "full_name": v["name"],
            "total_days": v["total"],
            "attended_days": v["attended"],
            "attendance_rate": attendance_rate(v["attended"], v["total"]),
            "standing": rate_label(attendance_rate(v["attended"], v["total"])),
        }
        for sid, v in by_student.items()
    ]
    students.sort(key=lambda x: (x["attendance_rate"] or 0))

    return json.dumps(
        {
            "start_date": start_date,
            "end_date": end_date,
            "dates_included": dates_included,
            "student_count": len(students),
            "students": students,
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 7 — get_absences_on_date
# ---------------------------------------------------------------------------


@mcp.tool()
async def get_absences_on_date(date_str: str) -> str:
    """Get a list of all absent or excused students on a specific date.

    Args:
        date_str: Date in 'YYYY-MM-DD' format (e.g. '2026-03-15').
    """
    records = await asyncio.to_thread(_query_date_records, date_str)
    if records is None:
        return json.dumps({"error": f"No attendance data for '{date_str}'"})

    absent = [r for r in records if not is_attended(r.get("status", ""))]
    return json.dumps(
        {
            "date": date_str,
            "absent_count": len(absent),
            "present_count": len(records) - len(absent),
            "absences": absent,
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 8 — execute_custom_query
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
    """Execute a custom read-only SQL SELECT query against the attendance table.

    Use this only when the above tools cannot satisfy the request — for example:
    multi-field filters, aggregations, custom sorting, or cross-column conditions.

    Only SELECT statements are permitted. Results are capped at 500 rows.

    Schema — table 'attendance':
      student_id      TEXT
      full_name       TEXT
      date_str        TEXT   YYYY-MM-DD
      status          TEXT   Present | Late | Late With Excuse | Absence With Excuse | Absent
      excuse_reason   TEXT

    (Run execute_custom_query("PRAGMA table_info(attendance)") to see the exact
    column names used in your database.)

    Args:
        sql: A valid SQLite SELECT statement.

    Example queries:
      SELECT student_id, date_str, status FROM attendance WHERE status = 'Absent'
      SELECT student_id, COUNT(*) AS absences FROM attendance WHERE status = 'Absent' GROUP BY student_id
      SELECT date_str, COUNT(*) AS total FROM attendance GROUP BY date_str ORDER BY date_str
      PRAGMA table_info(attendance)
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
        print(f"WARNING: Could not read 'attendance' table from {_db_path()}")
        print("         Start the frontend server once to initialise the database.")
    else:
        print(f"Column map: {FIELD_TO_COL}")
    print(f"Database : {_db_path()}")
    print(f"MCP server at http://{HOST}:{PORT}/mcp")
    mcp.run(transport="http", host=HOST, port=PORT)
