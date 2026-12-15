#!/usr/bin/env python3
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""MCP Server for EduAgent student data.

Queries the Payload CMS SQLite database (frontend/db.sqlite) and exposes
tools for listing students, querying individual student attributes, and
running custom SQL for cases the built-in tools cannot handle.

Usage:
    python students.py
    EDUAGENT_DB_PATH=/path/to/db.sqlite python students.py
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
PORT = int(os.getenv("PORT", 5774))

mcp = FastMCP(
    "eduagent-students",
    instructions=(
        "Tools for querying the EduAgent students table directly from SQLite. "
        "Call query_all_students to discover student IDs. "
        "Call query_student_attributes to look up specific fields by ID or name. "
        "Call execute_custom_query only when the above tools cannot satisfy the request."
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

STUDENT_FIELDS = [
    "studentId",
    "fullName",
    "gender",
    "dob",
    "grade",
    "classSection",
    "enrollmentDate",
    "guardianName",
    "contactNumber",
    "contactEmail",
]

_MAX_ROWS = 500


def _camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _build_column_map() -> dict[str, str]:
    try:
        with _connect() as conn:
            db_cols = {
                row[1] for row in conn.execute("PRAGMA table_info(students)").fetchall()
            }
    except Exception:
        return {}
    return {
        field: field if field in db_cols else _camel_to_snake(field)
        for field in STUDENT_FIELDS
        if field in db_cols or _camel_to_snake(field) in db_cols
    }


FIELD_TO_COL: dict[str, str] = _build_column_map()
COL_TO_FIELD: dict[str, str] = {v: k for k, v in FIELD_TO_COL.items()}


def _row_to_student(row: dict, fields: list[str] | None = None) -> dict:
    result = {COL_TO_FIELD[col]: val for col, val in row.items() if col in COL_TO_FIELD}
    if fields:
        result = {k: v for k, v in result.items() if k in fields}
    return result


# ---------------------------------------------------------------------------
# Tool 1 — query_all_students
# ---------------------------------------------------------------------------


def _query_all_students() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM students ORDER BY full_name"
            if "full_name" in COL_TO_FIELD
            else "SELECT * FROM students"
        ).fetchall()
    return [
        {
            "studentId": _row_to_student(dict(r)).get("studentId", ""),
            "fullName": _row_to_student(dict(r)).get("fullName", ""),
        }
        for r in rows
    ]


@mcp.tool()
async def query_all_students() -> str:
    """Return the student roster: every student's ID and full name, sorted
    alphabetically. Use this first to discover who is in the database before
    calling query_student_attributes or execute_custom_query.
    Returns a list of {studentId, fullName} objects.
    """
    result = await asyncio.to_thread(_query_all_students)
    result.sort(key=lambda x: x["fullName"].lower())
    return json.dumps({"count": len(result), "students": result}, indent=2)


# ---------------------------------------------------------------------------
# Tool 2 — query_student_attributes
# ---------------------------------------------------------------------------


def _query_student_attributes(
    identifier: str, attributes: list[str] | None
) -> list[dict] | str:
    id_col = FIELD_TO_COL.get("studentId", "student_id")
    name_col = FIELD_TO_COL.get("fullName", "full_name")

    with _connect() as conn:
        rows = conn.execute(
            f"SELECT * FROM students WHERE {id_col} = ?",
            (identifier.strip(),),
        ).fetchall()

        if not rows:
            rows = conn.execute(
                f"SELECT * FROM students WHERE LOWER({name_col}) LIKE LOWER(?)",
                (f"%{identifier.strip()}%",),
            ).fetchall()

    if not rows:
        return f"No student found matching '{identifier}'."

    return [_row_to_student(dict(r), attributes) for r in rows]


@mcp.tool()
async def query_student_attributes(
    identifier: str,
    attributes: list[str] | None = None,
) -> str:
    """Fetch attributes for a student matched by ID or name.

    Lookup order:
      1. Exact match on studentId.
      2. Case-insensitive LIKE match on fullName (may return multiple students).

    Use this to look up a student's grade, class, contact details, or
    any combination of fields. Provide a list of attribute names to limit the
    response to only the fields you need.

    Args:
        identifier: A student ID (e.g. 'STU-8901') or a full/partial name
                    (e.g. 'Ahmad', 'ali'). Call query_all_students to find IDs.
        attributes: Optional list of field names to return. Omit to return all
                    fields. Available fields:
                      studentId, fullName, gender, dob, grade, classSection,
                      enrollmentDate, guardianName, contactNumber, contactEmail

    Examples:
      query_student_attributes("STU-8901")
      query_student_attributes("Ahmad", ["grade", "classSection"])
      query_student_attributes("ali", ["fullName", "studentId", "guardianName"])
    """
    invalid = [f for f in (attributes or []) if f not in STUDENT_FIELDS]
    if invalid:
        return json.dumps(
            {
                "error": f"Unknown attribute(s): {invalid}",
                "available_attributes": STUDENT_FIELDS,
            }
        )

    result = await asyncio.to_thread(_query_student_attributes, identifier, attributes)

    if isinstance(result, str):
        return json.dumps({"error": result})
    return json.dumps({"count": len(result), "students": result}, indent=2)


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
    """Execute a custom read-only SQL SELECT query against the students table.

    Use this only when query_all_students and query_student_attributes cannot
    satisfy the request — for example: multi-field filters, aggregations,
    custom sorting, or cross-column conditions.

    Only SELECT statements are permitted. Results are capped at 500 rows.

    Schema — table 'students':
      student_id          TEXT    unique student identifier
      full_name           TEXT    student display name
      gender              TEXT
      dob                 TEXT    date of birth
      grade               TEXT
      class_section       TEXT
      enrollment_date     TEXT
      guardian_name       TEXT
      contact_number      TEXT
      contact_email       TEXT

    (Run execute_custom_query("PRAGMA table_info(students)") to see the exact
    column names used in your database.)

    Args:
        sql: A valid SQLite SELECT statement.

    Example queries:
      SELECT grade, COUNT(*) AS total FROM students GROUP BY grade ORDER BY grade
      SELECT student_id, full_name FROM students WHERE class_section LIKE '4%'
      PRAGMA table_info(students)
    """
    if not sql or not sql.strip():
        return json.dumps({"error": "Supply a SQL SELECT query."})

    # Allow PRAGMA as a schema-inspection helper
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
        print(f"WARNING: Could not read 'students' table from {_db_path()}")
        print("         Start the frontend server once to initialise the database.")
    else:
        print(f"Column map: {FIELD_TO_COL}")

    print(f"MCP server at http://{HOST}:{PORT}/mcp")
    mcp.run(transport="http", host=HOST, port=PORT)
