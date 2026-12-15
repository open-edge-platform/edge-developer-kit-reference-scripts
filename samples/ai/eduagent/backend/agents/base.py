# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Base Agent
==========
Shared plumbing for the workflow assistants.

Each assistant is a teacher-facing role (e.g. Class Monitor Assistant) that
completes one workflow end-to-end. It composes tools from any MCP server it
needs (see agents/toolsets.py) and calls the shared LLM endpoint.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any, AsyncIterator, Callable

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from pydantic import BaseModel

from agents.skills import agent_settings, get_skill, load_skills, render


async def call_mcp(url: str, tool_name: str, arguments: dict[str, Any] | None = None) -> str:
    """Call *tool_name* on the MCP server at *url* and return its first text item."""
    async with streamable_http_client(url) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            result = await session.call_tool(tool_name, arguments or {})
            if result.content:
                item = result.content[0]
                return item.text if hasattr(item, "text") else str(item)
            return ""


def parse_json(text: str) -> Any:
    """Parse JSON from an MCP tool result, returning None when it is not JSON."""
    try:
        return json.loads(text)
    except (TypeError, ValueError):
        return None


def strip_think(text: str) -> str:
    return re.sub(r"<think>[\s\S]*?</think>", "", text or "").strip()


class BaseAgent:
    """Base class for every workflow assistant."""

    NAME: str = "base"
    TITLE: str = ""
    DESCRIPTION: str = ""
    DUTIES: list[str] = []
    ICON: str = "Bot"
    # Validates the ``settings`` declared in this agent's SKILL.md files.
    SETTINGS: type[BaseModel] | None = None

    def __init__(self) -> None:
        self._llm_base = os.getenv("LLM_BASE_URL", "http://localhost:8081/v1")
        self._llm_key = os.getenv("OPENAI_API_KEY", "dummy")
        self._llm_model = os.getenv("LLM_MODEL", "dummy")

    @classmethod
    def profile(cls) -> dict:
        return {
            "name": cls.NAME,
            "title": cls.TITLE,
            "description": cls.DESCRIPTION,
            "duties": cls.DUTIES,
            "icon": cls.ICON,
            "settings": cls.current_settings().model_dump() if cls.SETTINGS else {},
            "skills": [
                {"name": s.name, "description": s.description}
                for s in load_skills(cls.NAME).values()
            ],
        }

    @classmethod
    def current_settings(cls):
        """This agent's settings as defined in its SKILL.md files."""
        assert cls.SETTINGS is not None
        return cls.SETTINGS(**agent_settings(cls.NAME))

    @classmethod
    def skill(cls, name: str, **values: object) -> str:
        """Return the instructions of this agent's skill *name* with placeholders filled."""
        return render(get_skill(cls.NAME, name).body, **values)

    # ------------------------------------------------------------------
    # LLM helpers
    # ------------------------------------------------------------------

    async def call_llm(
        self,
        messages: list[dict],
        *,
        max_tokens: int | None = 1024,
        temperature: float | None = 0.3,
        base_url: str | None = None,
        timeout: float = 180,
    ) -> str:
        """Send *messages* to the LLM and return the reply text without <think> blocks."""
        body: dict[str, Any] = {"model": self._llm_model, "messages": messages}
        if temperature is not None:
            body["temperature"] = temperature
        if max_tokens is not None:
            body["max_tokens"] = max_tokens
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(
                f"{base_url or self._llm_base}/chat/completions",
                headers={"Authorization": f"Bearer {self._llm_key}"},
                json=body,
            )
            resp.raise_for_status()
            data = resp.json()
            content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
            return strip_think(content or "")

    def build_llm(self, max_tokens: int = 1024):
        from llama_index.llms.openai_like import OpenAILike

        return OpenAILike(
            model=self._llm_model,
            api_base=self._llm_base,
            api_key=self._llm_key,
            is_chat_model=True,
            is_function_calling_model=True,
            max_tokens=max_tokens,
            context_window=7168,
        )

    async def stream_react(
        self,
        tools: list[Callable],
        system_prompt: str,
        query: str,
        max_iterations: int = 6,
    ) -> AsyncIterator[str]:
        """Run a ReAct agent over *tools* and stream its answer tokens."""
        from llama_index.core.agent.workflow import AgentStream, ReActAgent
        from llama_index.core.workflow import Context

        agent = ReActAgent(
            tools=tools,
            llm=self.build_llm(),
            system_prompt=system_prompt,
            max_iterations=max_iterations,
        )
        handler = agent.run(query, ctx=Context(agent))
        async for ev in handler.stream_events():
            if isinstance(ev, AgentStream):
                yield ev.delta
        await handler
