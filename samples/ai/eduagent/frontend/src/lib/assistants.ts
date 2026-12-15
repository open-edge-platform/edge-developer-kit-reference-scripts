// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload, type Where } from "payload"
import config from "@payload-config"
import { sanitizeInsightText } from "./insightText"
import { renderTeacherText, sanitizeContent, type ReportEvidence } from "./reportEvidence"
import { hashEvidence, toRecord, withPrevious } from "./reportStore"
import { resolveGatewayUrl, safeWorkflowPath } from "./safeUrl"

// Server-only: calls the backend workflow assistants and persists their output.

export const GATEWAY_URL = resolveGatewayUrl(process.env.AGENT_GATEWAY_URL)

export type InsightDomain = "attendance" | "behavioral" | "mastery" | "holistic"

export class GatewayError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export async function callWorkflow<T>(path: string, body: unknown, timeoutMs = 180_000): Promise<T> {
  let res: Response
  try {
    res = await fetch(
      new Request(`${GATEWAY_URL}${safeWorkflowPath(path)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      }),
    )
  } catch (err) {
    throw new GatewayError(err instanceof Error ? err.message : String(err), 502)
  }
  if (!res.ok) throw new GatewayError(await res.text(), res.status)
  return (await res.json()) as T
}

const INSIGHT_COLLECTION = {
  attendance: "attendance-insights",
  behavioral: "behavioral-insights",
  mastery: "mastery-insights",
  holistic: "correlation-insights",
} as const

/** Ask the Class Monitor Assistant for an insight and replace the stored one. */
export async function generateInsight(domain: InsightDomain, studentId?: string) {
  const data = await callWorkflow<{ response: string }>("/workflows/insight", {
    domain,
    student_id: studentId ?? null,
  })
  const insight = sanitizeInsightText(data.response)
  const generatedAt = new Date().toISOString()
  const collection = INSIGHT_COLLECTION[domain]
  const payload = await getPayload({ config })

  if (collection === "correlation-insights") {
    const sid = studentId ?? ""
    const old = await payload.find({ collection, where: { studentId: { equals: sid } }, limit: 100 })
    await Promise.all(old.docs.map((d) => payload.delete({ collection, id: d.id })))
    await payload.create({ collection, data: { studentId: sid, insight, generatedAt } })
  } else {
    const type = studentId ? "student" : "class"
    const where: Where = studentId
      ? { and: [{ type: { equals: type } }, { studentId: { equals: studentId } }] }
      : { type: { equals: type } }
    const old = await payload.find({ collection, where, limit: 100 })
    await Promise.all(old.docs.map((d) => payload.delete({ collection, id: d.id })))
    await payload.create({ collection, data: { type, studentId: studentId ?? "", insight, generatedAt } })
  }

  return { insight, generatedAt }
}

/** Ask the Report Writing Assistant for a draft and store it as a pending report. */
export async function generateReport(studentId: string) {
  const payload = await getPayload({ config })
  const [observations, previous] = await Promise.all([
    payload.find({ collection: "observations", where: { studentId: { equals: studentId } }, sort: "-date", limit: 5 }),
    payload.find({
      collection: "reports",
      where: { and: [{ studentId: { equals: studentId } }, { status: { equals: "approved" } }] },
      sort: "-approvedAt",
      limit: 1,
    }),
  ])
  const data = await callWorkflow<{
    response: string
    metrics?: { attendanceRate?: number; behaviorAvg?: number; masteryLevel?: string }
    evidence?: ReportEvidence
    draft?: unknown
    model?: string
  }>(
    "/workflows/report",
    {
      student_id: studentId,
      observations: observations.docs.map((o) => ({ date: o.date ?? "", note: o.note ?? "" })),
    },
    600_000,
  )
  const evidence = data.evidence ? withPrevious(data.evidence, previous.docs[0]) : null
  const draft = sanitizeContent(data.draft)
  const summaryText = draft ? renderTeacherText(draft) : sanitizeInsightText(data.response)
  const generatedAt = new Date().toISOString()

  // Replace the previous pending draft, keep approved reports
  const old = await payload.find({
    collection: "reports",
    where: { and: [{ studentId: { equals: studentId } }, { status: { equals: "pending" } }] },
    limit: 100,
  })
  await Promise.all(old.docs.map((d) => payload.delete({ collection: "reports", id: d.id })))
  const doc = await payload.create({
    collection: "reports",
    data: {
      studentId,
      summaryText,
      status: "pending",
      generatedAt,
      ...(data.metrics ?? {}),
      ...(evidence
        ? {
          evidence: evidence as unknown as Record<string, unknown>,
          evidenceHash: hashEvidence(evidence),
          periodFrom: evidence.period.from,
          periodTo: evidence.period.to,
          studentName: evidence.student.fullName,
          grade: evidence.student.grade,
          classSection: evidence.student.classSection,
        }
        : {}),
      ...(draft
        ? {
          aiDraft: draft as unknown as Record<string, unknown>,
          content: draft as unknown as Record<string, unknown>,
          language: draft.language,
        }
        : {}),
      model: data.model,
    },
  })

  return { summaryText, generatedAt, record: toRecord(doc) }
}
