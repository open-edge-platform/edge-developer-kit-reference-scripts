// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"

export const dynamic = "force-dynamic"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ studentId: string }> },
) {
  const { studentId } = await params
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "observations",
    where: { studentId: { equals: studentId } },
    sort: "-createdAt",
    limit: 500,
  })
  return Response.json(
    result.docs.map((d) => ({ id: String(d.id), date: d.date, note: d.note })),
  )
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ studentId: string }> },
) {
  const { studentId } = await params
  const payload = await getPayload({ config })
  const { date, note } = await request.json()
  const doc = await payload.create({
    collection: "observations",
    data: { studentId, date, note },
  })
  return Response.json({ id: String(doc.id), date: doc.date, note: doc.note })
}
