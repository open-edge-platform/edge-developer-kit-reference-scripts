# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
EduAgent Backend Gateway
========================
Single HTTP entry point for the frontend. The frontend never talks to an MCP
server directly; requests are handled by four workflow assistants:

  Class Monitor Assistant   POST /workflows/insight
  Report Writing Assistant  POST /workflows/report
  Exam Marking Assistant    POST /workflows/exam-marking
  Teacher Q&A Assistant     POST /query, /query/stream (via the orchestrator)

Run:
    uvicorn gateway:app --host 0.0.0.0 --port 8000 --reload

Environment variables (optional):
    LLM_BASE_URL        – text model, OpenAI-compatible   (default: http://localhost:8081/v1)
    VISION_LLM_BASE_URL – vision model for exam marking   (default: http://localhost:8082/v1)
    LLM_MODEL           – model name                      (default: dummy)
    OPENAI_API_KEY      – API key
"""

import json
import os
import sys
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

sys.path.insert(0, os.path.dirname(__file__))

from agents.assistant_agent import AssistantAgent
from agents.exam_marking_agent import ExamMarkingAgent, SheetReadError
from agents.insight_agent import InsightAgent
from agents.report_agent import Observation, ReportAgent
from orchestrator.agent import OrchestratorAgent

app = FastAPI(
    title="EduAgent Gateway API",
    description="Single backend entry point for the workflow assistants.",
    version="2.0.0",
)

# In production, restrict allow_origins to your real domain.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["POST", "GET", "OPTIONS"],
    allow_headers=["*"],
)

ASSISTANTS = [InsightAgent, ReportAgent, ExamMarkingAgent, AssistantAgent]

_orchestrator: OrchestratorAgent | None = None


def get_orchestrator() -> OrchestratorAgent:
    global _orchestrator
    if _orchestrator is None:
        _orchestrator = OrchestratorAgent()
    return _orchestrator


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class QueryRequest(BaseModel):
    query: str
    student_id: str | None = None


class QueryResponse(BaseModel):
    response: str
    agents_used: list[str]
    metadata: dict


class InsightRequest(BaseModel):
    domain: Literal["attendance", "behavioral", "mastery", "holistic", "early_warning"]
    student_id: str | None = None
    context: str = Field(default="", max_length=4000)


class ReportRequest(BaseModel):
    student_id: str = Field(min_length=1)
    observations: list[Observation] = Field(default_factory=list, max_length=20)


class MarkingEntry(BaseModel):
    number: str | int
    question: str = ""
    marks: str | int | float = 0
    scheme: str = ""


class ExamMarkingRequest(BaseModel):
    image: str = Field(min_length=1, description="Base64-encoded JPEG without data: prefix")
    # Empty prompts fall back to the Exam Marking Assistant's skills.
    ocr_prompt: str = ""
    grading_prompt: str = ""
    entries: list[MarkingEntry] = []


def _error(exc: Exception) -> HTTPException:
    return HTTPException(status_code=500, detail=str(exc))


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@app.get("/health")
async def health():
    return {"status": "ok", "service": "eduagent-gateway"}


@app.get("/agents")
async def list_assistants():
    """Describe each workflow assistant, including its SKILL-defined settings."""
    return {"assistants": [a.profile() for a in ASSISTANTS]}


@app.post("/query", response_model=QueryResponse)
async def handle_query(request: QueryRequest) -> QueryResponse:
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="query must not be empty")
    try:
        result = await get_orchestrator().run(request.query.strip(), request.student_id)
        return QueryResponse(**result)
    except Exception as exc:
        raise _error(exc) from exc


@app.post("/query/stream")
async def handle_query_stream(request: QueryRequest):
    """SSE streaming endpoint used by the chat."""
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="query must not be empty")

    async def event_generator():
        try:
            async for evt in get_orchestrator().run_stream(request.query.strip(), request.student_id):
                yield f"data: {json.dumps(evt)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'t': 'error', 'message': str(exc)})}\n\n"
        finally:
            yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/workflows/insight")
async def run_insight(request: InsightRequest):
    """Class Monitor Assistant: domain insight, holistic profile or early-warning scan."""
    try:
        result = await InsightAgent().run(request.domain, request.student_id, request.context)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise _error(exc) from exc
    return {"assistant": InsightAgent.TITLE, **result}


@app.post("/workflows/report")
async def run_report(request: ReportRequest):
    """Report Writing Assistant: draft a progress report from fresh data."""
    try:
        result = await ReportAgent().run(request.student_id.strip(), request.observations)
    except Exception as exc:
        raise _error(exc) from exc
    return {"assistant": ReportAgent.TITLE, **result}


@app.post("/workflows/exam-marking")
async def run_exam_marking(request: ExamMarkingRequest):
    """Exam Marking Assistant: read the sheet, grade each answer, total and flag."""
    try:
        result = await ExamMarkingAgent().run(
            request.image,
            request.ocr_prompt,
            request.grading_prompt,
            [e.model_dump() for e in request.entries],
        )
    except SheetReadError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise _error(exc) from exc
    return {"assistant": ExamMarkingAgent.TITLE, **result}


if __name__ == "__main__":
    port = int(os.getenv("GATEWAY_PORT", "8000"))
    uvicorn.run("gateway:app", host="0.0.0.0", port=port, reload=False)
