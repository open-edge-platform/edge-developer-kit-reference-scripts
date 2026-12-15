// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export function sanitizeInsightText(text: string): string {
  // Strip <think> blocks, then keep only the final Answer: section from ReAct output
  let result = text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?think>/gi, "")
    .trim()
  const idx = result.lastIndexOf("Answer:")
  if (idx !== -1) result = result.slice(idx + "Answer:".length).trim()
  return stripMarkdown(result).replace(/\n{3,}/g, "\n\n").trim()
}

// Insights render as plain text, so drop markdown emphasis/heading markers the LLM adds.
function stripMarkdown(text: string): string {
  return text
    .replace(/^(\s*)[*+]\s+/gm, "$1- ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, "$1$2")
    .replace(/\*\*/g, "")
}
