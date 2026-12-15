// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { onDataChanged } from "../../../lib/agentTasks"

export const dynamic = "force-dynamic"

export async function GET() {
  const payload = await getPayload({ config })
  const result = await payload.find({ collection: "standard-records", limit: 100000 })
  return Response.json(
    result.docs.map((d) => {
      const doc = d as typeof d & { term?: string }
      return {
        studentId: doc.studentId,
        fullName: doc.fullName,
        subject: doc.subject,
        term: doc.term ?? "",
        examGrade: doc.examGrade,
        achievedLevel: doc.achievedLevel,
        standardCode: doc.standardCode,
        description: doc.description,
        status: doc.status,
      }
    }),
  )
}

/** POST /api/standard-records — replaces every posted student × subject */
export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const records = (await request.json()) as Array<{
    studentId: string
    fullName: string
    subject: string
    term: string
    examGrade: string
    achievedLevel: string
    standardCode: string
    description: string
    status: "Achieved" | "Not Achieved" | null | undefined
  }>
  const keyOf = (r: { studentId?: string | null; subject?: string | null }) => `${r.studentId}|${r.subject ?? ""}`
  const postedKeys = new Set(records.map(keyOf))
  const ids = [...new Set(records.map((r) => r.studentId))]
  const candidates = await payload.find({
    collection: "standard-records",
    where: { studentId: { in: ids.length ? ids : ["__none__"] } },
    limit: 100000,
  })
  const replaced = candidates.docs.filter((d) => postedKeys.has(keyOf(d)))
  await Promise.all(
    replaced.map((d) => payload.delete({ collection: "standard-records", id: d.id })),
  )
  // Insert new
  await Promise.all(records.map((r) => payload.create({ collection: "standard-records", data: r, draft: false })))
  onDataChanged("mastery", "upload").catch(() => { })
  return Response.json({ ok: true, count: records.length })
}
