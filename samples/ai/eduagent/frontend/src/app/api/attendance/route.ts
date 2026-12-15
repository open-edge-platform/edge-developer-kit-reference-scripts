// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { onDataChanged } from "../../../lib/agentTasks"

export const dynamic = "force-dynamic"

/** GET /api/attendance — returns all records grouped by dateStr */
export async function GET() {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "attendance",
    limit: 100000,
  })
  // Group into Record<dateStr, records[]>
  const store: Record<string, object[]> = {}
  for (const doc of result.docs) {
    const d = doc.dateStr as string
    if (!store[d]) store[d] = []
    store[d].push({
      studentId: doc.studentId,
      fullName: doc.fullName,
      status: doc.status,
      excuseReason: doc.excuseReason ?? "",
    })
  }
  return Response.json(store)
}

/** POST /api/attendance — body: { dateStr, records[] }
 *  Replaces the given date's records for the posted students. */
export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const { dateStr, records } = (await request.json()) as {
    dateStr: string
    records: { studentId: string; fullName: string; status: string; excuseReason: string }[]
  }
  const affected = [...new Set(records.map((r) => r.studentId))]
  const existing = await payload.find({
    collection: "attendance",
    where: { and: [{ dateStr: { equals: dateStr } }, { studentId: { in: affected } }] },
    limit: 10000,
  })
  await Promise.all(
    existing.docs.map((d) => payload.delete({ collection: "attendance", id: d.id })),
  )
  // Insert new records
  await Promise.all(
    records.map((r) =>
      payload.create({ collection: "attendance", data: { ...r, dateStr, status: r.status as "Present" | "Late" | "Late With Excuse" | "Absence With Excuse" | "Absent" } }),
    ),
  )
  onDataChanged("attendance", "upload").catch(() => { })
  return Response.json({ ok: true, count: records.length })
}
