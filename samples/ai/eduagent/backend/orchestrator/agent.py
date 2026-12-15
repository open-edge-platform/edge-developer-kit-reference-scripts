# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Orchestrator
============
Hands each chat request to exactly one workflow assistant:

  Frontend -> Gateway -> OrchestratorAgent -> IntentRouter
                                  ├── Teacher Q&A Assistant   (ReAct over chosen toolsets)
                                  ├── Class Monitor Assistant (insights / early warning)
                                  └── Report Writing Assistant (draft report)
"""

from __future__ import annotations

from typing import AsyncIterator

from agents.assistant_agent import AssistantAgent
from agents.insight_agent import InsightAgent
from agents.report_agent import ReportAgent
from orchestrator.router import IntentRouter, Route


class OrchestratorAgent:
    """Top-level dispatcher – the only agent the chat endpoints interact with."""

    def __init__(self) -> None:
        self._router = IntentRouter()

    async def _run_workflow(self, route: Route, query: str, student_id: str | None) -> str:
        if route.workflow == "insight":
            result = await InsightAgent().run(route.domain or "early_warning", student_id)
            return result["response"]
        if route.workflow == "report" and student_id:
            result = await ReportAgent().run(student_id)
            return result["response"]
        return await AssistantAgent().run(query, student_id, route.toolsets)

    @staticmethod
    def _title(route: Route) -> str:
        return {
            "insight": InsightAgent.TITLE,
            "report": ReportAgent.TITLE,
        }.get(route.workflow, AssistantAgent.TITLE)

    async def run(self, query: str, student_id: str | None = None) -> dict:
        route = await self._router.route(query, student_id)
        response = await self._run_workflow(route, query, student_id)
        return {
            "response": response,
            "agents_used": [self._title(route)],
            "metadata": {
                "query": query,
                "student_id": student_id,
                "workflow": route.workflow,
                "toolsets": route.toolsets,
                "domain": route.domain,
            },
        }

    async def run_stream(
        self,
        query: str,
        student_id: str | None = None,
    ) -> AsyncIterator[dict]:
        """Yield SSE-ready dicts for the gateway."""
        route = await self._router.route(query, student_id)
        yield {"t": "start", "agents_used": [self._title(route)]}
        if route.workflow == "assistant":
            async for token in AssistantAgent().run_stream(query, student_id, route.toolsets):
                yield {"t": "chunk", "v": token}
        else:
            yield {
                "t": "chunk",
                "v": await self._run_workflow(route, query, student_id),
            }
