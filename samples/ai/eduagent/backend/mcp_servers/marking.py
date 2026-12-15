#!/usr/bin/env python3
# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""MCP Server for EduAgent exam marking data.

Queries the Payload CMS SQLite database (frontend/db.sqlite) directly.
Reads the 'exam_records' table which stores graded exam paper results
produced by the AI exam marker.

Each record stores:
  recordId / record_id          : unique identifier
  timestamp                     : ISO 8601 string
  studentName / student_name    : student name (may be empty)
  studentId  / student_id       : student ID   (may be empty)
  dataEntriesJson / data_entries_json : JSON array of {number, question, marks, scheme}
  ocrText / ocr_text            : raw OCR-extracted text
  llmResultJson / llm_result_json : JSON {prompt, response: [
      {questionNumber, extractedAnswer, feedback,
       marksAwardedOverMaxMarks, marksAccumulatedOverMaxMarksAccumulated, humanReview}
  ]}

Usage:
    python marking.py
    EDUAGENT_DB_PATH=/path/to/db.sqlite python marking.py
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
PORT = int(os.getenv("PORT", 5780))

mcp = FastMCP(
    "eduagent-marking",
    instructions=(
        "Tools for querying AI exam marking records in EduAgent. "
        "Call list_exam_records to see all graded papers. "
        "Call get_student_exam_records to look up a specific student's exams. "
        "Call get_class_exam_summary for class-wide statistics. "
        "Call get_question_analysis for per-question performance across all records. "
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

EXAM_FIELDS = [
    "recordId",
    "timestamp",
    "studentName",
    "studentId",
    "dataEntriesJson",
    "ocrText",
    "llmResultJson",
]

_MAX_ROWS = 500


def _camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _resolve_table_name() -> str:
    """Detect whether Payload stored the collection as exam_records or exam-records."""
    try:
        with _connect() as conn:
            for tbl in ("exam_records", "exam-records"):
                rows = conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                    (tbl,),
                ).fetchall()
                if rows:
                    return tbl
    except Exception:
        pass
    return "exam_records"


_TABLE_NAME: str = _resolve_table_name()


def _build_column_map() -> dict[str, str]:
    try:
        with _connect() as conn:
            db_cols = {
                row[1]
                for row in conn.execute(
                    f'PRAGMA table_info("{_TABLE_NAME}")'
                ).fetchall()
            }
    except Exception:
        return {}
    return {
        field: field if field in db_cols else _camel_to_snake(field)
        for field in EXAM_FIELDS
        if field in db_cols or _camel_to_snake(field) in db_cols
    }


FIELD_TO_COL: dict[str, str] = _build_column_map()
COL_TO_FIELD: dict[str, str] = {v: k for k, v in FIELD_TO_COL.items()}


# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------


def _parse_marks(marks_str: str) -> tuple[int, int]:
    """Parse 'awarded/max' string → (awarded, max).  Returns (0, 0) on failure."""
    m = re.match(r"(\d+(?:\.\d+)?)/(\d+(?:\.\d+)?)", str(marks_str or ""))
    if not m:
        return 0, 0
    return int(float(m.group(1))), int(float(m.group(2)))


def _record_total(llm_result_json: str) -> tuple[int, int]:
    """Return (total_awarded, total_max) from the last response entry."""
    try:
        data = json.loads(llm_result_json or "{}")
        response = data.get("response", [])
        if not response:
            return 0, 0
        last = response[-1]
        return _parse_marks(last.get("marksAccumulatedOverMaxMarksAccumulated", ""))
    except Exception:
        return 0, 0


def _record_summary(row: sqlite3.Row) -> dict:
    """Build a lightweight summary dict from a row (no full JSON blobs)."""
    d = dict(row)
    rid_col = FIELD_TO_COL.get("recordId", "record_id")
    ts_col = FIELD_TO_COL.get("timestamp", "timestamp")
    sn_col = FIELD_TO_COL.get("studentName", "student_name")
    si_col = FIELD_TO_COL.get("studentId", "student_id")
    llm_col = FIELD_TO_COL.get("llmResultJson", "llm_result_json")

    awarded, total = _record_total(d.get(llm_col, "") or "")
    pct = round(awarded / total * 100) if total else None

    return {
        "recordId": d.get(rid_col, ""),
        "timestamp": d.get(ts_col, ""),
        "studentName": d.get(sn_col, "") or "",
        "studentId": d.get(si_col, "") or "",
        "totalAwarded": awarded,
        "totalMax": total,
        "percentage": pct,
        "passed": (pct >= 50) if pct is not None else None,
    }


# ---------------------------------------------------------------------------
# Tool 1 — list_exam_records
# ---------------------------------------------------------------------------


def _query_all_records() -> list[dict]:
    ts_col = FIELD_TO_COL.get("timestamp", "timestamp")
    with _connect() as conn:
        rows = conn.execute(
            f'SELECT * FROM "{_TABLE_NAME}" ORDER BY {ts_col} DESC LIMIT {_MAX_ROWS}'
        ).fetchall()
    return [_record_summary(r) for r in rows]


@mcp.tool()
async def list_exam_records() -> str:
    """List all graded exam records, newest first.

    Returns a summary for each record:
      recordId, timestamp, studentName, studentId,
      totalAwarded, totalMax, percentage, passed (true if ≥ 50%).
    """
    records = await asyncio.to_thread(_query_all_records)
    return json.dumps({"count": len(records), "records": records}, indent=2)


# ---------------------------------------------------------------------------
# Tool 2 — get_student_exam_records
# ---------------------------------------------------------------------------


def _query_student_records(identifier: str) -> list[dict]:
    si_col = FIELD_TO_COL.get("studentId", "student_id")
    sn_col = FIELD_TO_COL.get("studentName", "student_name")
    pat = f"%{identifier}%"
    with _connect() as conn:
        rows = conn.execute(
            f'SELECT * FROM "{_TABLE_NAME}" '
            f"WHERE {si_col} = ? OR {si_col} LIKE ? OR {sn_col} LIKE ? "
            f"ORDER BY rowid DESC LIMIT {_MAX_ROWS}",
            (identifier.strip(), pat, pat),
        ).fetchall()
    return [_record_summary(r) for r in rows]


@mcp.tool()
async def get_student_exam_records(identifier: str) -> str:
    """Get all exam records for a student by their student ID or name.

    Args:
        identifier: Student ID (e.g. 'STU-0001') or partial/full name.

    Returns a list of record summaries sorted newest first.
    """
    records = await asyncio.to_thread(_query_student_records, identifier)
    return json.dumps({"count": len(records), "records": records}, indent=2)


# ---------------------------------------------------------------------------
# Tool 3 — get_exam_record_detail
# ---------------------------------------------------------------------------


def _query_record_detail(record_id: str) -> dict | None:
    rid_col = FIELD_TO_COL.get("recordId", "record_id")
    llm_col = FIELD_TO_COL.get("llmResultJson", "llm_result_json")
    de_col = FIELD_TO_COL.get("dataEntriesJson", "data_entries_json")
    ocr_col = FIELD_TO_COL.get("ocrText", "ocr_text")
    sn_col = FIELD_TO_COL.get("studentName", "student_name")
    si_col = FIELD_TO_COL.get("studentId", "student_id")
    ts_col = FIELD_TO_COL.get("timestamp", "timestamp")

    with _connect() as conn:
        row = conn.execute(
            f'SELECT * FROM "{_TABLE_NAME}" WHERE {rid_col} = ? LIMIT 1',
            (record_id.strip(),),
        ).fetchone()
    if not row:
        return None
    d = dict(row)
    llm_data = json.loads(d.get(llm_col, "{}") or "{}")
    de_data = json.loads(d.get(de_col, "[]") or "[]")
    awarded, total = _record_total(d.get(llm_col, "") or "")
    return {
        "recordId": d.get(rid_col, ""),
        "timestamp": d.get(ts_col, ""),
        "studentName": d.get(sn_col, "") or "",
        "studentId": d.get(si_col, "") or "",
        "totalAwarded": awarded,
        "totalMax": total,
        "percentage": round(awarded / total * 100) if total else None,
        "ocrText": d.get(ocr_col, "") or "",
        "dataEntries": de_data,
        "llmResponse": llm_data.get("response", []),
    }


@mcp.tool()
async def get_exam_record_detail(record_id: str) -> str:
    """Get full detail for a single graded exam record by its recordId.

    Returns: recordId, timestamp, studentName, studentId, totalAwarded,
    totalMax, percentage, ocrText, dataEntries (marking scheme used), and
    full llmResponse with per-question extractedAnswer, feedback, marks, and
    humanReview flag.
    """
    detail = await asyncio.to_thread(_query_record_detail, record_id)
    if detail is None:
        return json.dumps({"error": f"Record '{record_id}' not found."})
    return json.dumps(detail, indent=2)


# ---------------------------------------------------------------------------
# Tool 4 — get_class_exam_summary
# ---------------------------------------------------------------------------


def _query_class_summary() -> dict:
    llm_col = FIELD_TO_COL.get("llmResultJson", "llm_result_json")
    sn_col = FIELD_TO_COL.get("studentName", "student_name")
    si_col = FIELD_TO_COL.get("studentId", "student_id")

    with _connect() as conn:
        rows = conn.execute(
            f'SELECT {si_col}, {sn_col}, {llm_col} FROM "{_TABLE_NAME}"'
        ).fetchall()

    scores: list[dict] = []
    pass_count = 0
    for row in rows:
        d = dict(row)
        awarded, total = _record_total(d.get(llm_col, "") or "")
        pct = round(awarded / total * 100) if total else None
        if pct is not None:
            scores.append(
                {
                    "studentId": d.get(si_col, "") or "",
                    "studentName": d.get(sn_col, "") or "",
                    "percentage": pct,
                    "passed": pct >= 50,
                }
            )
            if pct >= 50:
                pass_count += 1

    if not scores:
        return {"count": 0, "message": "No exam records with scores found."}

    avg = round(sum(s["percentage"] for s in scores) / len(scores), 1)
    pass_rate = round(pass_count / len(scores) * 100, 1)

    buckets = {
        "0-49": 0,
        "50-59": 0,
        "60-69": 0,
        "70-79": 0,
        "80-89": 0,
        "90-100": 0,
    }
    for s in scores:
        p = s["percentage"]
        if p < 50:
            buckets["0-49"] += 1
        elif p < 60:
            buckets["50-59"] += 1
        elif p < 70:
            buckets["60-69"] += 1
        elif p < 80:
            buckets["70-79"] += 1
        elif p < 90:
            buckets["80-89"] += 1
        else:
            buckets["90-100"] += 1

    return {
        "totalRecords": len(scores),
        "averagePercentage": avg,
        "passRate": pass_rate,
        "passCount": pass_count,
        "failCount": len(scores) - pass_count,
        "distribution": buckets,
        "studentScores": sorted(scores, key=lambda x: x["percentage"], reverse=True),
    }


@mcp.tool()
async def get_class_exam_summary() -> str:
    """Get class-wide exam statistics across all graded records.

    Returns: totalRecords, averagePercentage, passRate, pass/fail counts,
    score distribution by band (0-49, 50-59, 60-69, 70-79, 80-89, 90-100),
    and a list of per-student percentages sorted highest first.
    """
    summary = await asyncio.to_thread(_query_class_summary)
    return json.dumps(summary, indent=2)


# ---------------------------------------------------------------------------
# Tool 5 — get_question_analysis
# ---------------------------------------------------------------------------


def _query_question_analysis() -> dict:
    llm_col = FIELD_TO_COL.get("llmResultJson", "llm_result_json")

    with _connect() as conn:
        rows = conn.execute(f'SELECT {llm_col} FROM "{_TABLE_NAME}"').fetchall()

    q_awarded: dict[str, list[int]] = defaultdict(list)
    q_max: dict[str, int] = {}
    q_human_review: dict[str, int] = defaultdict(int)

    for row in rows:
        raw = dict(row).get(llm_col, "") or ""
        try:
            data = json.loads(raw)
            for entry in data.get("response", []):
                qnum = str(entry.get("questionNumber", ""))
                awarded, max_marks = _parse_marks(
                    entry.get("marksAwardedOverMaxMarks", "")
                )
                if qnum and max_marks > 0:
                    q_awarded[qnum].append(awarded)
                    q_max[qnum] = max_marks
                    if entry.get("humanReview"):
                        q_human_review[qnum] += 1
        except Exception:
            continue

    questions = []
    for qnum in sorted(q_awarded.keys(), key=lambda x: int(x) if x.isdigit() else 0):
        vals = q_awarded[qnum]
        avg = round(sum(vals) / len(vals), 2) if vals else 0
        max_m = q_max.get(qnum, 0)
        questions.append(
            {
                "questionNumber": qnum,
                "maxMarks": max_m,
                "averageAwarded": avg,
                "averagePercentage": round(avg / max_m * 100, 1) if max_m else None,
                "sampleCount": len(vals),
                "humanReviewCount": q_human_review[qnum],
            }
        )

    return {"questionCount": len(questions), "questions": questions}


@mcp.tool()
async def get_question_analysis() -> str:
    """Analyse per-question performance across all graded exam records.

    For each question returns: questionNumber, maxMarks, averageAwarded,
    averagePercentage, sampleCount (how many papers included this question),
    and humanReviewCount (how often AI flagged it for human review).
    Useful for identifying which questions students find most difficult.
    """
    analysis = await asyncio.to_thread(_query_question_analysis)
    return json.dumps(analysis, indent=2)


# ---------------------------------------------------------------------------
# Tool 6 — execute_custom_query
# ---------------------------------------------------------------------------


def _run_query(sql: str) -> list[dict]:
    sql_stripped = sql.strip()
    if not re.match(r"(?i)^\s*select\b", sql_stripped):
        raise ValueError("Only SELECT statements are permitted.")
    with _connect() as conn:
        rows = conn.execute(sql_stripped).fetchmany(_MAX_ROWS)
    return [dict(r) for r in rows]


@mcp.tool()
async def execute_custom_query(sql: str) -> str:
    """Run a read-only SQL SELECT against the exam records table (max 500 rows).

    Table: exam_records
    Columns (snake_case): id, record_id, timestamp, student_name, student_id,
                          data_entries_json, ocr_text, llm_result_json
    Note: column names may use camelCase depending on the Payload CMS version —
    use execute_custom_query('PRAGMA table_info(exam_records)') to inspect columns.
    Only SELECT statements are accepted.
    """
    try:
        rows = await asyncio.to_thread(_run_query, sql)
        return json.dumps({"rows": rows, "count": len(rows)}, indent=2)
    except Exception as exc:
        return json.dumps({"error": str(exc)})


# ---------------------------------------------------------------------------
# Server entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    mcp.run(transport="streamable-http", host=HOST, port=PORT)
