// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { sendTelegramReport } from "../../../../../lib/telegram"
import { generateReportPdf } from "../../../../../lib/reportPdf"
import { GatewayError, generateReport } from "../../../../../lib/assistants"
import { resolveTasks, upsertReview } from "../../../../../lib/agentTasks"
import {
  compactContent,
  renderTeacherText,
  sanitizeContent,
  verifyReport,
} from "../../../../../lib/reportEvidence"
import { findLatestReport, hashApproval, pdfDataFor, toRecord } from "../../../../../lib/reportStore"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// GET — the latest report for a student, with its evidence snapshot
// ---------------------------------------------------------------------------

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ studentId: string }> },
) {
  const { studentId } = await params
  const doc = await findLatestReport(studentId)
  return Response.json({ report: doc ? toRecord(doc) : null })
}

// ---------------------------------------------------------------------------
// POST — ask the Report Writing Assistant for a draft, saved as a pending report
// ---------------------------------------------------------------------------

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ studentId: string }> },
) {
  const { studentId } = await params

  try {
    const { summaryText, generatedAt, record } = await generateReport(studentId)
    await upsertReview({
      agent: "report",
      kind: `report:${studentId}`,
      title: `Draft report: ${record.evidence?.student.fullName ?? studentId}`,
      summary: summaryText.slice(0, 400),
      trigger: "manual",
      studentId,
      targetView: "reports",
      completedAt: generatedAt,
    })
    return Response.json({ report: record })
  } catch (err) {
    const status = err instanceof GatewayError ? err.status : 500
    const msg = err instanceof Error ? err.message : String(err)
    return Response.json({ error: msg, report: null }, { status })
  }
}

// ---------------------------------------------------------------------------
// PATCH — save the teacher's edits, or approve the report
// ---------------------------------------------------------------------------

type PatchBody = {
  action?: "save" | "approve"
  content?: unknown
  teacherNotes?: string
  approvedBy?: string
  acceptIssues?: boolean
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ studentId: string }> },
) {
  const { studentId } = await params
  const body = (await req.json().catch(() => ({}))) as PatchBody
  const action = body.action ?? "approve"
  const payload = await getPayload({ config })

  const doc = await findLatestReport(studentId)
  if (!doc) return Response.json({ error: "Report not found" }, { status: 404 })
  if (doc.status === "approved")
    return Response.json(
      { error: "This report is already approved. Generate a new draft to make changes." },
      { status: 409 },
    )

  const current = toRecord(doc)
  if (current.integrity === "modified")
    return Response.json(
      { error: "The stored evidence no longer matches its fingerprint. Generate a new draft." },
      { status: 409 },
    )

  const content = body.content !== undefined ? sanitizeContent(body.content) : current.content
  if (body.content !== undefined && !content)
    return Response.json({ error: "Invalid report content" }, { status: 400 })
  const teacherNotes = (body.teacherNotes ?? current.teacherNotes ?? "").slice(0, 4000)
  const summaryText = content ? renderTeacherText(content) : (doc.summaryText ?? "")

  if (action === "save") {
    const saved = await payload.update({
      collection: "reports",
      id: doc.id,
      data: {
        content: content as unknown as Record<string, unknown>,
        teacherNotes,
        summaryText,
      },
    })
    return Response.json({ report: toRecord(saved) })
  }

  const approvedBy = (body.approvedBy ?? "").trim().slice(0, 100)
  if (!approvedBy)
    return Response.json({ error: "Enter the approving teacher's name." }, { status: 400 })

  const checks = content ? verifyReport(content, current.evidence) : []
  const errors = checks.filter((c) => c.level === "error").length
  if (errors && !body.acceptIssues)
    return Response.json(
      { error: `${errors} statement(s) do not match the evidence.`, checks },
      { status: 422 },
    )

  const finalContent = content ? compactContent(content) : null
  const approvedAt = new Date().toISOString()
  const approvalHash = current.evidenceHash
    ? hashApproval({
        evidenceHash: current.evidenceHash,
        content: finalContent,
        teacherNotes,
        approvedBy,
        approvedAt,
      })
    : undefined

  const studentResult = await payload.find({
    collection: "students",
    where: { studentId: { equals: studentId } },
    limit: 1,
  })
  const student = studentResult.docs[0]

  // Persist approval; denormalised student fields let the report be resent later
  const approved = await payload.update({
    collection: "reports",
    id: doc.id,
    data: {
      status: "approved",
      approvedAt,
      approvedBy,
      approvalHash,
      approvedWithIssues: errors,
      teacherNotes,
      summaryText: finalContent ? renderTeacherText(finalContent) : summaryText,
      ...(finalContent ? { content: finalContent as unknown as Record<string, unknown> } : {}),
      studentName: student?.fullName ?? doc.studentName ?? studentId,
      grade: student?.grade ?? doc.grade ?? "",
      classSection: student?.classSection ?? doc.classSection ?? "",
    },
  })
  await resolveTasks(`report:${studentId}`)

  const pdfData = await pdfDataFor(approved, "full")
  await sendTelegramReport(pdfData.studentName, studentId, approvedAt, generateReportPdf(pdfData))

  return Response.json({ ok: true, approvedAt, report: toRecord(approved) })
}
