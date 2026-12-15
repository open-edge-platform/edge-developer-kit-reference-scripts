// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { onDataChanged } from "../../../lib/agentTasks"

export const dynamic = "force-dynamic"

type AssessmentDoc = {
  studentId?: string | null
  fullName?: string | null
  subject?: string | null
  term?: string | null
  examGrade?: string | null
  overallLevel?: string | null
}

export async function GET() {
  const payload = await getPayload({ config })
  const result = await payload.find({ collection: "mastery-assessments", limit: 100000 })
  return Response.json(
    result.docs.map((d) => {
      const doc = d as unknown as AssessmentDoc
      return {
        studentId: doc.studentId ?? "",
        fullName: doc.fullName ?? "",
        subject: doc.subject ?? "",
        term: doc.term ?? "",
        examGrade: doc.examGrade ?? "",
        overallLevel: doc.overallLevel ?? "",
      }
    }),
  )
}

/** POST /api/mastery-assessments — replaces any posted student/subject/term */
export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const assessments = (await request.json()) as Array<{
    studentId: string
    fullName: string
    subject: string
    term: string
    examGrade: string
    overallLevel: string
  }>
  const keyOf = (a: AssessmentDoc) => `${a.studentId}|${a.subject ?? ""}|${a.term || "Term 1"}`
  const postedKeys = new Set(assessments.map(keyOf))
  const ids = [...new Set(assessments.map((a) => a.studentId))]
  const candidates = await payload.find({
    collection: "mastery-assessments",
    where: { studentId: { in: ids.length ? ids : ["__none__"] } },
    limit: 100000,
  })
  const replaced = candidates.docs.filter((d) => postedKeys.has(keyOf(d as unknown as AssessmentDoc)))
  await Promise.all(
    replaced.map((d) =>
      payload.delete({ collection: "mastery-assessments", id: d.id }),
    ),
  )
  await Promise.all(
    assessments.map((a) =>
      payload.create({ collection: "mastery-assessments", data: a, draft: false }),
    ),
  )
  onDataChanged("mastery", "save").catch(() => { })
  return Response.json({ ok: true, count: assessments.length })
}
