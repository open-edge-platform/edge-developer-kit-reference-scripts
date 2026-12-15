// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { StudentEntry } from "./types"

export function now(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })
}

/** Split raw agent output into reasoning steps and the final answer. */
export function parseResponse(raw: string): {
  reasoning: string
  answer: string
} {
  let reasoning = ""
  let rest = raw

  // Pull out <think>…</think> blocks
  const thinkBlocks = [...raw.matchAll(/<think>([\s\S]*?)<\/think>/gi)]
  if (thinkBlocks.length) {
    reasoning = thinkBlocks.map((m) => m[1].trim()).join("\n\n")
    rest = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim()
  }

  // For ReAct format: everything before the last "Answer:" is also reasoning
  const answerIdx = rest.lastIndexOf("Answer:")
  if (answerIdx !== -1) {
    const before = rest.slice(0, answerIdx).trim()
    if (before) reasoning = reasoning ? `${reasoning}\n\n${before}` : before
    rest = rest.slice(answerIdx + "Answer:".length).trim()
  }

  return { reasoning: reasoning.trim(), answer: rest.trim() || raw.trim() }
}

export function isSendToTelegramIntent(text: string): boolean {
  return /send.*(?:report|summary|progress).*(?:telegram|tg)|(?:telegram|tg).*(?:send|forward)|send.*(?:to\s+)?telegram/i.test(
    text,
  )
}

export function matchStudent(
  text: string,
  students: StudentEntry[],
): StudentEntry | null {
  const t = text.toLowerCase()
  // Full name match first
  const exact = students.find(
    (s) => s.fullName && t.includes(s.fullName.toLowerCase()),
  )
  if (exact) return exact
  // Individual name-part match (min 3 chars to avoid noise)
  return (
    students.find((s) =>
      (s.fullName ?? "")
        .toLowerCase()
        .split(/\s+/)
        .some((p) => p.length >= 3 && t.includes(p)),
    ) ?? null
  )
}

export const SUGGESTIONS = [
  "Which students have low attendance?",
  "Show class behavioral summary",
  "Who is at risk in mastery?",
  "Show me stored insights for the class",
  "List all students",
  "Show pending progress reports",
  "Send report for [student name] to Telegram",
]
