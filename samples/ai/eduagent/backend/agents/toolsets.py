# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Toolsets
========
Async tool functions that proxy the MCP servers, grouped by data source.
Workflow agents compose the toolsets they need; the MCP servers remain the
read-only data layer.
"""

from __future__ import annotations

import os
from typing import Any, Callable

from agents.base import call_mcp

STUDENTS_URL = os.getenv("STUDENT_MCP_URL", "http://localhost:5774/mcp")
ATTENDANCE_URL = os.getenv("ATTENDANCE_MCP_URL", "http://localhost:5775/mcp")
BEHAVIORAL_URL = os.getenv("BEHAVIORAL_MCP_URL", "http://localhost:5776/mcp")
MASTERY_URL = os.getenv("MASTERY_MCP_URL", "http://localhost:5777/mcp")
INSIGHTS_URL = os.getenv("INSIGHTS_MCP_URL", "http://localhost:5778/mcp")
REPORTS_URL = os.getenv("REPORTS_MCP_URL", "http://localhost:5779/mcp")
MARKING_URL = os.getenv("MARKING_MCP_URL", "http://localhost:5780/mcp")


# ── Students ─────────────────────────────────────────────────────────────────


async def query_all_students() -> str:
    """Return the full student roster: studentId and fullName, sorted alphabetically."""
    return await call_mcp(STUDENTS_URL, "query_all_students")


async def query_student_attributes(
    identifier: str, attributes: list[str] | None = None
) -> str:
    """Fetch profile fields for a student matched by ID or name (case-insensitive).

    Available attributes: studentId, fullName, gender, dob, grade, classSection,
    enrollmentDate, guardianName, contactNumber, contactEmail.
    Pass attributes=None to return all fields.
    """
    args: dict[str, Any] = {"identifier": identifier}
    if attributes:
        args["attributes"] = attributes
    return await call_mcp(STUDENTS_URL, "query_student_attributes", args)


async def query_students_table(sql: str) -> str:
    """Run a read-only SQL SELECT against the students table (max 500 rows).

    Table: students(student_id, full_name, gender, dob, grade, class_section,
                   enrollment_date, guardian_name, contact_number, contact_email).
    Only SELECT is accepted.
    """
    return await call_mcp(STUDENTS_URL, "execute_custom_query", {"sql": sql})


# ── Attendance ───────────────────────────────────────────────────────────────


async def list_recorded_dates() -> str:
    """List all dates that have attendance records, in chronological order."""
    return await call_mcp(ATTENDANCE_URL, "list_recorded_dates")


async def get_attendance_for_date(date_str: str) -> str:
    """Return every student's attendance record for date_str (YYYY-MM-DD)."""
    return await call_mcp(ATTENDANCE_URL, "get_attendance_for_date", {"date_str": date_str})


async def get_student_attendance_summary(student_id: str) -> str:
    """Return total days, attended count, absence count, rate %, and standing label for a student."""
    return await call_mcp(
        ATTENDANCE_URL, "get_student_attendance_summary", {"student_id": student_id}
    )


async def get_student_attendance_by_month(student_id: str) -> str:
    """Return month-by-month attendance breakdown (attended, absent, rate) for a student."""
    return await call_mcp(
        ATTENDANCE_URL, "get_student_attendance_by_month", {"student_id": student_id}
    )


async def get_class_attendance_summary(class_section: str = "") -> str:
    """Return class-wide summary: average rate, Good/At-Risk/Critical counts, and per-student list.

    Pass class_section (e.g. '4A') to limit to one class; empty = every student.
    """
    args = {"class_section": class_section} if class_section else {}
    return await call_mcp(ATTENDANCE_URL, "get_class_attendance_summary", args)


async def get_date_range_attendance(start_date: str, end_date: str) -> str:
    """Return attendance records for all students between start_date and end_date (YYYY-MM-DD)."""
    return await call_mcp(
        ATTENDANCE_URL,
        "get_date_range_attendance",
        {"start_date": start_date, "end_date": end_date},
    )


async def get_absences_on_date(date_str: str) -> str:
    """Return only the absent or excused students on date_str (YYYY-MM-DD)."""
    return await call_mcp(ATTENDANCE_URL, "get_absences_on_date", {"date_str": date_str})


async def query_attendance_table(sql: str) -> str:
    """Run a read-only SQL SELECT against the attendance table (max 500 rows).

    Table: attendance(student_id TEXT, full_name TEXT, date_str TEXT, status TEXT, excuse_reason TEXT)
    Statuses: Present | Late | Late With Excuse | Absence With Excuse | Absent
    Present / Late / Late With Excuse count as attended. Only SELECT is accepted.
    """
    return await call_mcp(ATTENDANCE_URL, "execute_custom_query", {"sql": sql})


# ── Behavioral ───────────────────────────────────────────────────────────────


async def list_available_weeks() -> str:
    """List all ISO week keys (YYYY-Www) that have behavioral records, newest first."""
    return await call_mcp(BEHAVIORAL_URL, "list_available_weeks")


async def get_week_behavioral(week_key: str) -> str:
    """Return all students' behavioral ratings for a specific ISO week (e.g. '2026-W03')."""
    return await call_mcp(BEHAVIORAL_URL, "get_week_behavioral", {"week_key": week_key})


async def get_student_behavioral_summary(student_id: str) -> str:
    """Return per-category averages, overall average, and label for a student.

    Categories: participation, collaboration, discipline, responsibility (each 1-4).
    Labels: 1=Needs Support | 2=Developing | 3=Consistent | 4=Exemplary.
    """
    return await call_mcp(
        BEHAVIORAL_URL, "get_student_behavioral_summary", {"student_id": student_id}
    )


async def get_student_weekly_trend(student_id: str) -> str:
    """Return week-by-week behavioral breakdown for a student."""
    return await call_mcp(
        BEHAVIORAL_URL, "get_student_weekly_trend", {"student_id": student_id}
    )


async def compare_students_behavior(student_ids: list[str]) -> str:
    """Return a side-by-side behavioral comparison for a list of student IDs."""
    return await call_mcp(
        BEHAVIORAL_URL, "compare_students_behavior", {"student_ids": student_ids}
    )


async def get_class_behavioral_summary(class_section: str = "") -> str:
    """Return class-wide behavioral averages, label distribution, and per-student summaries.

    Pass class_section (e.g. '4A') to limit to one class; empty = every student.
    """
    args = {"class_section": class_section} if class_section else {}
    return await call_mcp(BEHAVIORAL_URL, "get_class_behavioral_summary", args)


async def query_behavioral_table(sql: str) -> str:
    """Run a read-only SQL SELECT against the behavioral table (max 500 rows).

    Table: behavioral(student_id TEXT, week_key TEXT, participation INT,
                      collaboration INT, discipline INT, responsibility INT)
    All rating columns use the 1-4 scale. Only SELECT is accepted.
    """
    return await call_mcp(BEHAVIORAL_URL, "execute_custom_query", {"sql": sql})


# ── Mastery ──────────────────────────────────────────────────────────────────


async def get_curriculum_standards() -> str:
    """Return the full curriculum standards table: standard_code, description, level."""
    return await call_mcp(MASTERY_URL, "get_curriculum_standards")


async def list_available_subjects() -> str:
    """List all subjects that have mastery assessment records."""
    return await call_mcp(MASTERY_URL, "list_available_subjects")


async def get_student_mastery(student_id: str) -> str:
    """Return per-subject mastery with standard-level detail and next target for a student.

    Levels: L1=Recall | L2=Understand | L3=Apply | L4=Analyse | L5=Evaluate | L6=Create.
    Standard status: Mastered (achieved level >= required) | Next Target | Not Yet Achieved.
    """
    return await call_mcp(MASTERY_URL, "get_student_mastery", {"student_id": student_id})


async def get_student_standard_records(student_id: str) -> str:
    """Return raw standard-level assessment records for a student."""
    return await call_mcp(
        MASTERY_URL, "get_student_standard_records", {"student_id": student_id}
    )


async def get_class_mastery_summary(class_section: str = "", subject: str = "") -> str:
    """Return class-wide mastery: average level, level distribution, and per-student summary.

    Optional filters: class_section (e.g. '4A') and subject (e.g. 'History').
    """
    args = {k: v for k, v in {"class_section": class_section, "subject": subject}.items() if v}
    return await call_mcp(MASTERY_URL, "get_class_mastery_summary", args)


async def get_students_by_level(level: str) -> str:
    """Return all students currently at a specific level (e.g. 'L3')."""
    return await call_mcp(MASTERY_URL, "get_students_by_level", {"level": level})


async def get_subject_mastery_summary(subject: str) -> str:
    """Return mastery summary for all students in a specific subject."""
    return await call_mcp(MASTERY_URL, "get_subject_mastery_summary", {"subject": subject})


async def get_next_targets_for_class() -> str:
    """Return each student's immediate next target standard across all subjects."""
    return await call_mcp(MASTERY_URL, "get_next_targets_for_class")


async def get_standard_mastery_breakdown(standard_code: str) -> str:
    """Return how many students have Mastered / are Targeting / Not Yet Achieved a specific standard."""
    return await call_mcp(
        MASTERY_URL, "get_standard_mastery_breakdown", {"standard_code": standard_code}
    )


async def query_mastery_tables(sql: str) -> str:
    """Run a read-only SQL SELECT against the mastery tables (max 500 rows).

    Tables: mastery_assessments(student_id, full_name, subject, term, exam_grade, overall_level)
            curriculum_standards(standard_code, description, level, subject)
    Only SELECT is accepted.
    """
    return await call_mcp(MASTERY_URL, "execute_custom_query", {"sql": sql})


# ── Exam marking records ─────────────────────────────────────────────────────


async def list_exam_records() -> str:
    """List all graded exam records (newest first) with score summaries.

    Returns: recordId, timestamp, studentName, studentId, totalAwarded, totalMax, percentage, passed.
    """
    return await call_mcp(MARKING_URL, "list_exam_records")


async def get_student_exam_records(identifier: str) -> str:
    """Get all exam records for a student by their ID (e.g. 'STU-0001') or partial/full name."""
    return await call_mcp(MARKING_URL, "get_student_exam_records", {"identifier": identifier})


async def get_exam_record_detail(record_id: str) -> str:
    """Get per-question marks, feedback, and humanReview flags for one graded exam record."""
    return await call_mcp(MARKING_URL, "get_exam_record_detail", {"record_id": record_id})


async def get_class_exam_summary() -> str:
    """Get class-wide exam statistics: average %, pass rate, score bands, per-student %."""
    return await call_mcp(MARKING_URL, "get_class_exam_summary")


async def get_question_analysis() -> str:
    """Per-question performance across all graded records; use to find the hardest questions."""
    return await call_mcp(MARKING_URL, "get_question_analysis")


async def query_exam_records_table(sql: str) -> str:
    """Run a read-only SQL SELECT against the exam_records table (max 500 rows).

    Columns: id, record_id, timestamp, student_name, student_id,
             data_entries_json, ocr_text, llm_result_json. Only SELECT is accepted.
    """
    return await call_mcp(MARKING_URL, "execute_custom_query", {"sql": sql})


# ── Stored insights ──────────────────────────────────────────────────────────


async def get_domain_insights(student_id: str = "") -> str:
    """Retrieve the latest stored class-level AI insights for attendance, behavioral and mastery at once.

    Leave student_id empty for class-level; a student_id returns that student's overall insight.
    """
    return await call_mcp(INSIGHTS_URL, "get_domain_insight", {"student_id": student_id})


async def get_correlation_insight(student_id: str) -> str:
    """Retrieve the latest stored overall insight for a student (covers attendance, behaviour, mastery)."""
    return await call_mcp(INSIGHTS_URL, "get_correlation_insight", {"student_id": student_id})


async def query_insight_tables(sql: str) -> str:
    """Run a read-only SQL SELECT against the stored insight tables (max 500 rows).

    Tables: attendance_insights, behavioral_insights, mastery_insights
            (type, student_id, insight, generated_at); type is 'class' | 'student'.
    """
    return await call_mcp(INSIGHTS_URL, "execute_custom_query", {"sql": sql})


# ── Stored reports ───────────────────────────────────────────────────────────


async def list_all_reports() -> str:
    """Return all stored progress reports sorted by most recently generated first."""
    return await call_mcp(REPORTS_URL, "list_all_reports")


async def get_student_reports(identifier: str) -> str:
    """Fetch all progress reports for a student matched by ID or name, most recent first."""
    return await call_mcp(REPORTS_URL, "get_student_reports", {"identifier": identifier})


async def get_reports_by_status(status: str) -> str:
    """Fetch progress reports by status: 'pending' (awaiting review) or 'approved'."""
    return await call_mcp(REPORTS_URL, "get_reports_by_status", {"status": status})


async def query_reports_table(sql: str) -> str:
    """Run a read-only SQL SELECT against the reports table (max 500 rows).

    Table: reports(student_id, student_name, grade, class_section, generated_at,
                  approved_at, status, attendance_rate, behavior_avg,
                  mastery_level, summary_text, teacher_notes)
    """
    return await call_mcp(REPORTS_URL, "execute_custom_query", {"sql": sql})


TOOLSETS: dict[str, list[Callable]] = {
    "students": [query_all_students, query_student_attributes, query_students_table],
    "attendance": [
        list_recorded_dates,
        get_attendance_for_date,
        get_student_attendance_summary,
        get_student_attendance_by_month,
        get_class_attendance_summary,
        get_date_range_attendance,
        get_absences_on_date,
        query_attendance_table,
    ],
    "behavioral": [
        list_available_weeks,
        get_week_behavioral,
        get_student_behavioral_summary,
        get_student_weekly_trend,
        compare_students_behavior,
        get_class_behavioral_summary,
        query_behavioral_table,
    ],
    "mastery": [
        get_curriculum_standards,
        list_available_subjects,
        get_student_mastery,
        get_student_standard_records,
        get_class_mastery_summary,
        get_students_by_level,
        get_subject_mastery_summary,
        get_next_targets_for_class,
        get_standard_mastery_breakdown,
        query_mastery_tables,
    ],
    "marking": [
        list_exam_records,
        get_student_exam_records,
        get_exam_record_detail,
        get_class_exam_summary,
        get_question_analysis,
        query_exam_records_table,
    ],
    "insights": [get_domain_insights, get_correlation_insight, query_insight_tables],
    "reports": [
        list_all_reports,
        get_student_reports,
        get_reports_by_status,
        query_reports_table,
    ],
}


def tools_for(names: list[str]) -> list[Callable]:
    tools: list[Callable] = []
    for name in names:
        tools.extend(TOOLSETS.get(name, []))
    return tools
