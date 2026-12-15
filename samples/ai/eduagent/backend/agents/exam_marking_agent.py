# Copyright (C) 2026 Intel Corporation
# SPDX-License-Identifier: Apache-2.0

"""
Exam Marking Assistant
======================
Marks scanned answer sheets so the teacher only reviews uncertain answers.

Workflow: read sheet (vision model) -> grade each question against the
marking scheme -> total the marks and flag answers needing human review.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

from pydantic import BaseModel, Field

from agents.base import BaseAgent, strip_think
from agents.skills import render


class ExamSettings(BaseModel):
    """Extra review rules on top of the model's own human_review flag."""

    flag_zero_marks: bool = False
    # 0 disables the rule
    flag_below_percent: float = Field(0, ge=0, le=100)


def extract_json(raw: str) -> dict | None:
    """Parse a JSON object from model output, tolerating fences and Python-style dicts."""
    text = strip_think(raw)
    fenced = re.search(r"```(?:json|python)?\s*([\s\S]*?)```", text)
    if fenced:
        text = fenced.group(1).strip()
    match = re.search(r"\{[\s\S]*\}", text)
    if not match:
        return None
    candidate = match.group(0)

    def attempt(s: str) -> dict | None:
        try:
            obj = json.loads(s)
            return obj if isinstance(obj, dict) else None
        except ValueError:
            pass
        # Several top-level objects separated by commas: {"1":{...}},{"2":{...}}
        try:
            arr = json.loads(f"[{s}]")
            if isinstance(arr, list) and all(isinstance(i, dict) for i in arr):
                merged: dict = {}
                for item in arr:
                    merged.update(item)
                return merged
        except ValueError:
            pass
        return None

    parsed = attempt(candidate)
    if parsed is not None:
        return parsed
    candidate = re.sub(r"([{,]\s*)'([^']+)'\s*:", r'\1"\2":', candidate)
    candidate = re.sub(r":\s*'([^']*)'", r': "\1"', candidate)
    candidate = re.sub(r"\bTrue\b", "true", candidate)
    candidate = re.sub(r"\bFalse\b", "false", candidate)
    return attempt(candidate)


def _number(value: Any) -> float:
    try:
        n = float(value)
        return int(n) if n.is_integer() else n
    except (TypeError, ValueError):
        return 0


class SheetReadError(RuntimeError):
    pass


class ExamMarkingAgent(BaseAgent):
    NAME = "exam"
    TITLE = "Exam Marking Assistant"
    DESCRIPTION = (
        "Reads scanned answer sheets, marks each answer against your marking "
        "scheme and flags the answers that need your judgement."
    )
    DUTIES = [
        "Read questions and answers from scanned papers",
        "Mark each answer against the marking scheme",
        "Flag uncertain answers for teacher review",
    ]
    ICON = "ClipboardCheck"
    SETTINGS = ExamSettings

    def __init__(self) -> None:
        super().__init__()
        self._vision_base = os.getenv("VISION_LLM_BASE_URL", "http://localhost:8082/v1")

    async def read_sheet(self, image_b64: str, ocr_prompt: str) -> dict:
        raw = await self.call_llm(
            [
                {
                    "role": "user",
                    "content": [
                        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}},
                        {"type": "text", "text": ocr_prompt or self.skill("answer-sheet-reading")},
                    ],
                }
            ],
            max_tokens=None,
            temperature=None,
            base_url=self._vision_base,
        )
        parsed = extract_json(raw)
        if parsed is None:
            raise SheetReadError(
                f"Could not read the answer sheet. Model output: {raw[:200]}"
            )
        return parsed

    async def grade(self, prompt: str, answer: str) -> dict | None:
        raw = await self.call_llm(
            [
                {"role": "system", "content": prompt},
                {"role": "user", "content": f"Evaluate the student's answer: {answer or 'No answer provided'}"},
            ],
            max_tokens=None,
            temperature=None,
            base_url=self._vision_base,
        )
        return extract_json(raw)

    async def run(
        self,
        image_b64: str,
        ocr_prompt: str,
        grading_prompt: str,
        entries: list[dict],
    ) -> dict:
        settings = self.current_settings()
        grading_prompt = grading_prompt or self.skill("answer-grading")
        sheet = await self.read_sheet(image_b64, ocr_prompt)

        ocr: dict[str, dict] = {}
        for key, value in sheet.items():
            if key in ("student_name", "student_id") or not str(key).isdigit() or int(key) <= 0:
                continue
            value = value if isinstance(value, dict) else {}
            ocr[str(int(key))] = {
                "question": str(value.get("question", "N/A")),
                "answer": str(value.get("answer", "")),
            }

        by_number = {str(e.get("number")): e for e in entries}
        numbers = (
            sorted(by_number.keys(), key=lambda n: _number(n))
            if entries
            else sorted(ocr.keys(), key=int)
        )

        results: list[dict] = []
        acc_marks: float = 0
        acc_max: float = 0
        last_prompt = grading_prompt
        for num in numbers:
            info = by_number.get(num, {})
            question = info.get("question") or ocr.get(num, {}).get("question", "N/A")
            max_marks = _number(info.get("marks", 0))
            last_prompt = render(
                grading_prompt,
                question=question,
                marks=max_marks,
                marking_scheme=info.get("scheme") or "N/A",
            )
            try:
                graded = await self.grade(last_prompt, ocr.get(num, {}).get("answer", ""))
            except Exception:
                graded = None
            if graded is None:
                continue
            given = _number(graded.get("marks_awarded"))
            acc_marks += given
            acc_max += max_marks
            review = bool(graded.get("human_review", False))
            if settings.flag_zero_marks and given == 0:
                review = True
            if settings.flag_below_percent and max_marks and given / max_marks * 100 < settings.flag_below_percent:
                review = True
            results.append(
                {
                    "questionNumber": num,
                    "extractedAnswer": str(graded.get("student_answer", "N/A")),
                    "feedback": str(graded.get("feedback", "N/A")),
                    "marksAwardedOverMaxMarks": f"{given}/{max_marks}",
                    "marksAccumulatedOverMaxMarksAccumulated": f"{acc_marks}/{acc_max}",
                    "humanReview": review,
                }
            )

        return {
            "studentName": str(sheet.get("student_name", "") or ""),
            "studentId": str(sheet.get("student_id", "") or ""),
            "ocr": ocr,
            "results": results,
            "prompt": last_prompt,
            "totalAwarded": acc_marks,
            "totalMax": acc_max,
            "needsReview": any(r["humanReview"] for r in results),
        }
