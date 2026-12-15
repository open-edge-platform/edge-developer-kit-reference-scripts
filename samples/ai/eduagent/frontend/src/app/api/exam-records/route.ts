// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { recordTask, resolveTasks, upsertReview } from "../../../lib/agentTasks"

export const dynamic = "force-dynamic"

/** GET /api/exam-records — returns all records sorted newest first */
export async function GET() {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "exam-records",
    sort: "-timestamp",
    limit: 1000,
    pagination: false,
  })

  const records = result.docs.map((d) => ({
    id: d.recordId as string,
    timestamp: d.timestamp as string,
    studentName: (d.studentName as string | undefined) || undefined,
    studentId: (d.studentId as string | undefined) || undefined,
    dataEntries: JSON.parse((d.dataEntriesJson as string) || "[]"),
    ocrResult: {
      text: (d.ocrText as string) || "",
      imagePreview: (d.ocrImagePreview as string | undefined) || undefined,
      overlayImage: (d.ocrOverlayImage as string | undefined) || undefined,
    },
    llmResult: JSON.parse((d.llmResultJson as string) || '{"prompt":"","response":[]}'),
  }))

  return Response.json(records)
}

/** POST /api/exam-records — upsert a record (create or replace by recordId) */
export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const body = (await request.json()) as {
    id: string
    timestamp: string
    studentName?: string
    studentId?: string
    dataEntries: unknown[]
    ocrResult: { text: string; imagePreview?: string; overlayImage?: string }
    llmResult: { prompt: string; response: unknown[] }
  }

  // Check if a document with this recordId already exists
  const existing = await payload.find({
    collection: "exam-records",
    where: { recordId: { equals: body.id } },
    limit: 1,
  })

  const data = {
    recordId: body.id,
    timestamp: body.timestamp,
    studentName: body.studentName ?? "",
    studentId: body.studentId ?? "",
    dataEntriesJson: JSON.stringify(body.dataEntries),
    ocrText: body.ocrResult.text,
    ocrImagePreview: body.ocrResult.imagePreview ?? "",
    ocrOverlayImage: body.ocrResult.overlayImage ?? "",
    llmResultJson: JSON.stringify(body.llmResult),
  }

  if (existing.docs.length > 0 && existing.docs[0]) {
    await payload.update({
      collection: "exam-records",
      id: existing.docs[0].id,
      data,
    })
  } else {
    await payload.create({ collection: "exam-records", data })
  }

  const results = (body.llmResult.response ?? []) as { questionNumber?: string; humanReview?: boolean }[]
  const flagged = results.filter((r) => r.humanReview).map((r) => r.questionNumber)
  const kind = `exam:${body.id}`
  const who = body.studentName || body.studentId || "Unnamed paper"
  const task = {
    agent: "exam" as const,
    kind,
    trigger: "upload" as const,
    studentId: body.studentId ?? "",
    targetView: "exam-marker",
    completedAt: new Date().toISOString(),
  }
  if (flagged.length) {
    await upsertReview({
      ...task,
      title: `Check marking: ${who}`,
      summary: `Question${flagged.length > 1 ? "s" : ""} ${flagged.join(", ")} flagged for human review.`,
    })
  } else if (existing.docs.length > 0) {
    await resolveTasks(kind)
  } else {
    await recordTask({ ...task, status: "done", title: `Marked paper: ${who}`, summary: "" })
  }

  return Response.json({ ok: true })
}
