// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { GatewayError, callWorkflow } from "../../../../lib/assistants"
import type { MarkingResult } from "../../../../lib/ai-exam-marking/types"

export const dynamic = "force-dynamic"

/** POST /api/exam-marker/mark — body: { image, ocrPrompt, gradingPrompt, entries } */
export async function POST(request: Request) {
  const { image, ocrPrompt, gradingPrompt, entries } = (await request.json()) as {
    image: string
    ocrPrompt: string
    gradingPrompt: string
    entries: { number: number | string; question: string; marks: number | string; scheme: string }[]
  }

  try {
    const result = await callWorkflow<MarkingResult>(
      "/workflows/exam-marking",
      {
        image,
        ocr_prompt: ocrPrompt,
        grading_prompt: gradingPrompt,
        entries: entries ?? [],
      },
      600_000,
    )
    return Response.json(result)
  } catch (err) {
    const status = err instanceof GatewayError ? err.status : 502
    const msg = err instanceof Error ? err.message : String(err)
    return Response.json({ error: msg }, { status })
  }
}
