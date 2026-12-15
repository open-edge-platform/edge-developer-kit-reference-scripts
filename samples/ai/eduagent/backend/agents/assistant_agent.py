# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Teacher Q&A Assistant
=====================
Answers the teacher's ad-hoc questions in chat by looking up live data
across the MCP servers (ReAct over the toolsets picked by the router).
"""

from __future__ import annotations

from typing import AsyncIterator, Literal

from pydantic import BaseModel

from agents.base import BaseAgent
from agents.toolsets import tools_for

DEFAULT_TOOLSETS = ["students", "insights"]


class QASettings(BaseModel):
    answer_style: Literal["concise", "detailed"] = "concise"
    language: Literal["english"] = "english"
    share_contacts: bool = False


def _system_prompt(s: QASettings) -> str:
    style = (
        "Answer concisely: a few sentences or a short list."
        if s.answer_style == "concise"
        else "Answer in detail with supporting numbers and a short explanation."
    )
    language = "Answer in English."
    contacts = (
        "You may share guardian contact details when asked."
        if s.share_contacts
        else "Never reveal guardian contact details (phone, email); suggest the student profile instead."
    )
    return f"{AssistantAgent.skill('teacher-qa')}{style}\n{language}\n{contacts}\n"


class AssistantAgent(BaseAgent):
    NAME = "assistant"
    TITLE = "Teacher Q&A Assistant"
    DESCRIPTION = (
        "Answers your questions about students, attendance, behaviour, mastery, "
        "exams and reports in plain language."
    )
    DUTIES = [
        "Look up any student or class data on request",
        "Explain stored insights and report status",
        "Summarise exam results and question difficulty",
    ]
    ICON = "MessageSquare"
    SETTINGS = QASettings

    async def run_stream(
        self,
        query: str,
        student_id: str | None = None,
        toolsets: list[str] | None = None,
    ) -> AsyncIterator[str]:
        tools = tools_for(toolsets or DEFAULT_TOOLSETS)
        full_query = f"[Student ID: {student_id}] {query}" if student_id else query
        prompt = _system_prompt(self.current_settings())
        async for token in self.stream_react(tools, prompt, full_query):
            yield token

    async def run(
        self,
        query: str,
        student_id: str | None = None,
        toolsets: list[str] | None = None,
    ) -> str:
        return "".join([tok async for tok in self.run_stream(query, student_id, toolsets)])
