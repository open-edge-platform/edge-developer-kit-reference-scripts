// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto"
import { getPayload } from "payload"
import config from "@payload-config"
import type { Report } from "../payload-types"
import {
  fmtNum,
  stableStringify,
  type ReportContent,
  type ReportEvidence,
  type ReportRecord,
} from "./reportEvidence"
import type { ReportPdfData } from "./reportPdf"

// Server-only: report persistence helpers, integrity hashes and PDF inputs.

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex")
}

export function hashEvidence(evidence: ReportEvidence): string {
  return sha256(stableStringify(evidence))
}

export function hashApproval(p: {
  evidenceHash: string
  content: ReportContent | null
  teacherNotes: string
  approvedBy: string
  approvedAt: string
}): string {
  return sha256(stableStringify(p))
}

function asObject<T>(value: unknown): T | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as T) : null
}

function integrity(doc: Report, evidence: ReportEvidence | null, content: ReportContent | null): ReportRecord["integrity"] {
  if (!evidence || !doc.evidenceHash) return "unavailable"
  if (hashEvidence(evidence) !== doc.evidenceHash) return "modified"
  if (doc.status === "approved" && doc.approvalHash) {
    const expected = hashApproval({
      evidenceHash: doc.evidenceHash,
      content,
      teacherNotes: doc.teacherNotes ?? "",
      approvedBy: doc.approvedBy ?? "",
      approvedAt: doc.approvedAt ?? "",
    })
    if (expected !== doc.approvalHash) return "modified"
  }
  return "verified"
}

export function toRecord(doc: Report): ReportRecord {
  const evidence = asObject<ReportEvidence>(doc.evidence)
  const content = asObject<ReportContent>(doc.content)
  return {
    studentId: doc.studentId,
    status: doc.status === "approved" ? "approved" : "pending",
    generatedAt: doc.generatedAt ?? null,
    approvedAt: doc.approvedAt ?? null,
    approvedBy: doc.approvedBy ?? null,
    teacherNotes: doc.teacherNotes ?? null,
    summaryText: doc.summaryText ?? null,
    evidence,
    evidenceHash: doc.evidenceHash ?? null,
    aiDraft: asObject<ReportContent>(doc.aiDraft),
    content,
    model: doc.model ?? null,
    approvalHash: doc.approvalHash ?? null,
    approvedWithIssues: doc.approvedWithIssues ?? null,
    integrity: integrity(doc, evidence, content),
  }
}

export async function findLatestReport(studentId: string): Promise<Report | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "reports",
    where: { studentId: { equals: studentId } },
    sort: "-generatedAt",
    limit: 1,
  })
  return result.docs[0] ?? null
}

/** Add the last approved report's headline numbers so progress can be shown and cited. */
export function withPrevious(evidence: ReportEvidence, previous: Report | undefined): ReportEvidence {
  if (!previous?.approvedAt) return evidence
  const date = previous.approvedAt.slice(0, 10)
  const facts = [...evidence.facts]
  const prev: NonNullable<ReportEvidence["previous"]> = { reportDate: date }
  if (typeof previous.attendanceRate === "number") {
    prev.attendanceRate = previous.attendanceRate
    facts.push({
      id: "PRV-ATT",
      domain: "previous",
      label: `Attendance at last report (${date})`,
      value: `${fmtNum(previous.attendanceRate)}%`,
      detail: "",
      source: "Previous approved report",
    })
  }
  if (typeof previous.behaviorAvg === "number") {
    prev.behaviorAvg = previous.behaviorAvg
    facts.push({
      id: "PRV-BEH",
      domain: "previous",
      label: `Behaviour at last report (${date})`,
      value: `${fmtNum(previous.behaviorAvg)}/4`,
      detail: "",
      source: "Previous approved report",
    })
  }
  return { ...evidence, previous: prev, facts }
}

export async function pdfDataFor(doc: Report, view: ReportPdfData["view"]): Promise<ReportPdfData> {
  const record = toRecord(doc)
  let studentName = doc.studentName ?? record.evidence?.student.fullName ?? ""
  let grade = doc.grade ?? record.evidence?.student.grade
  let classSection = doc.classSection ?? record.evidence?.student.classSection
  if (!studentName) {
    const payload = await getPayload({ config })
    const student = (
      await payload.find({ collection: "students", where: { studentId: { equals: doc.studentId } }, limit: 1 })
    ).docs[0]
    studentName = student?.fullName ?? doc.studentId
    grade = student?.grade ?? grade
    classSection = student?.classSection ?? classSection
  }
  return {
    view,
    studentName,
    studentId: doc.studentId,
    grade,
    classSection,
    status: record.status,
    summaryText: doc.summaryText ?? "",
    teacherNotes: doc.teacherNotes ?? "",
    generatedAt: record.generatedAt,
    approvedAt: record.approvedAt,
    approvedBy: record.approvedBy,
    attendanceRate: doc.attendanceRate,
    behaviorAvg: doc.behaviorAvg,
    masteryLevel: doc.masteryLevel,
    evidence: record.evidence,
    content: record.content,
    aiDraft: record.aiDraft,
    evidenceHash: record.evidenceHash,
    approvalHash: record.approvalHash,
    approvedWithIssues: record.approvedWithIssues,
    model: record.model,
  }
}
