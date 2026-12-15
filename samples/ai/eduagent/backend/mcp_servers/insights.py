#!/usr/bin/env python3
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""MCP Server for EduAgent insight queries.

Queries the Payload CMS SQLite database (frontend/db.sqlite) directly.
Only the three insight tables are involved:
  attendance_insights  — AI-generated attendance insights (class or student)
  behavioral_insights  — AI-generated behavioral insights (class or student)
  mastery_insights     — AI-generated mastery insights    (class or student)

Usage:
  python insights.py
  EDUAGENT_DB_PATH=/path/to/db.sqlite python insights.py
"""

import asyncio
import json
import os
import pathlib
import re
import sqlite3

from fastmcp import FastMCP

# ---------------------------------------------------------------------------
# Database path resolution
# ---------------------------------------------------------------------------

_SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
_DEFAULT_DB = str(_SCRIPT_DIR.parent.parent / "frontend" / "db.sqlite")

HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", 5778))

mcp = FastMCP(
    "eduagent-insights",
    instructions=(
        "Tools for querying stored AI-generated insights in EduAgent. "
        "Use get_domain_insight to retrieve class-level or student-level insights. "
        "Call execute_custom_query only when get_domain_insight cannot satisfy the request."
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

INSIGHT_FIELDS = ["type", "studentId", "insight", "generatedAt"]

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


ATT_INS_COL: dict[str, str] = _build_column_map("attendance_insights", INSIGHT_FIELDS)
ATT_INS_COL_REV: dict[str, str] = {v: k for k, v in ATT_INS_COL.items()}
BEH_INS_COL: dict[str, str] = _build_column_map("behavioral_insights", INSIGHT_FIELDS)
BEH_INS_COL_REV: dict[str, str] = {v: k for k, v in BEH_INS_COL.items()}
MAS_INS_COL: dict[str, str] = _build_column_map("mastery_insights", INSIGHT_FIELDS)
MAS_INS_COL_REV: dict[str, str] = {v: k for k, v in MAS_INS_COL.items()}

# correlation_insights has no 'type' column — always student-scoped
CORR_FIELDS = ["studentId", "insight", "generatedAt"]
CORR_INS_COL: dict[str, str] = _build_column_map("correlation_insights", CORR_FIELDS)
CORR_INS_COL_REV: dict[str, str] = {v: k for k, v in CORR_INS_COL.items()}


def _row_to(row: sqlite3.Row, col_rev: dict[str, str]) -> dict:
    return {col_rev[col]: val for col, val in dict(row).items() if col in col_rev}


# ---------------------------------------------------------------------------
# DB query function
# ---------------------------------------------------------------------------


def _query_insight_sync(
    table: str,
    col: dict[str, str],
    col_rev: dict[str, str],
    type_val: str,
    student_id: str = "",
) -> dict | None:
    type_col = col.get("type", "type")
    sid_col = col.get("studentId", "student_id")
    gen_col = col.get("generatedAt", "generated_at")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM {table} WHERE {type_col} = ? AND {sid_col} = ? "
            f"ORDER BY {gen_col} DESC LIMIT 1",
            (type_val, student_id),
        ).fetchall()
    if not rows:
        return None
    return _row_to(rows[0], col_rev)


# ---------------------------------------------------------------------------
# Tool 1 — get_domain_insight
# ---------------------------------------------------------------------------


@mcp.tool()
async def get_domain_insight(student_id: str = "") -> str:
    """Retrieve the latest stored AI-generated class-level insights for all three domains at once.

    Per-student insights are a single overall insight (see get_correlation_insight), so a
    student_id returns that instead.

    Args:
        student_id: Student ID (e.g. 'STU-8901') for the student's overall insight,
                    or empty string (default) for class-level insights.
    """
    if student_id.strip():
        result = await asyncio.to_thread(_query_correlation_insight_sync, student_id.strip())
        return json.dumps(
            result or {"error": f"No overall insight found for student '{student_id.strip()}'."},
            indent=2,
        )
    type_val = "class"
    sid = ""

    att, beh, mas = await asyncio.gather(
        asyncio.to_thread(
            _query_insight_sync,
            "attendance_insights",
            ATT_INS_COL,
            ATT_INS_COL_REV,
            type_val,
            sid,
        ),
        asyncio.to_thread(
            _query_insight_sync,
            "behavioral_insights",
            BEH_INS_COL,
            BEH_INS_COL_REV,
            type_val,
            sid,
        ),
        asyncio.to_thread(
            _query_insight_sync,
            "mastery_insights",
            MAS_INS_COL,
            MAS_INS_COL_REV,
            type_val,
            sid,
        ),
    )

    scope = "class"
    return json.dumps(
        {
            "scope": scope,
            "attendance": att or {"error": f"No attendance insight found for {scope}"},
            "behavioral": beh or {"error": f"No behavioral insight found for {scope}"},
            "mastery": mas or {"error": f"No mastery insight found for {scope}"},
        },
        indent=2,
    )


# ---------------------------------------------------------------------------
# Tool 2 — get_correlation_insight
# ---------------------------------------------------------------------------


def _query_correlation_insight_sync(student_id: str) -> dict | None:
    sid_col = CORR_INS_COL.get("studentId", "student_id")
    gen_col = CORR_INS_COL.get("generatedAt", "generated_at")
    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM correlation_insights WHERE {sid_col} = ? "
            f"ORDER BY {gen_col} DESC LIMIT 1",
            (student_id,),
        ).fetchall()
    if not rows:
        return None
    return _row_to(rows[0], CORR_INS_COL_REV)


@mcp.tool()
async def get_correlation_insight(student_id: str) -> str:
    """Retrieve the latest stored correlation insight for a student.

    Correlation insights are cross-domain narratives that synthesise attendance,
    behavioral, and mastery data into patterns, risk flags, and recommendations.

    Args:
        student_id: Student ID (e.g. 'STU-8901').
    """
    if not student_id.strip():
        return json.dumps({"error": "student_id is required."})
    result = await asyncio.to_thread(
        _query_correlation_insight_sync, student_id.strip()
    )
    if result is None:
        return json.dumps(
            {"error": f"No correlation insight found for student '{student_id}'."}
        )
    return json.dumps(result, indent=2)


# ---------------------------------------------------------------------------
# Tool 3 — execute_custom_query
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
    """Execute a custom read-only SQL SELECT query against the insight tables.

    Use this only when get_domain_insight cannot satisfy the request.
    Only SELECT statements are permitted. Results are capped at 500 rows.

    Available tables:
      attendance_insights  — type, student_id, insight, generated_at
      behavioral_insights  — type, student_id, insight, generated_at
      mastery_insights     — type, student_id, insight, generated_at
      correlation_insights — student_id, insight, generated_at

    (Run execute_custom_query("PRAGMA table_info(correlation_insights)") to see exact column names.)

    Args:
        sql: A valid SQLite SELECT statement.

    Example queries:
      SELECT * FROM attendance_insights WHERE type = 'class' ORDER BY generated_at DESC LIMIT 1
      SELECT * FROM behavioral_insights WHERE type = 'student' AND student_id = 'STU-8901'
      SELECT * FROM mastery_insights ORDER BY generated_at DESC LIMIT 5
      PRAGMA table_info(attendance_insights)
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
            ("attendance_insights", ATT_INS_COL),
            ("behavioral_insights", BEH_INS_COL),
            ("mastery_insights", MAS_INS_COL),
        ]
        if not m
    ]
    if missing:
        print(f"WARNING: Could not read table(s) {missing} from {_db_path()}")
        print("         Start the frontend server once to initialise the database.")
    else:
        print(f"Attendance insight columns : {ATT_INS_COL}")
        print(f"Behavioral insight columns : {BEH_INS_COL}")
        print(f"Mastery insight columns    : {MAS_INS_COL}")
    print(f"Database : {_db_path()}")
    print(f"MCP server at http://{HOST}:{PORT}/mcp")
    mcp.run(transport="http", host=HOST, port=PORT)
