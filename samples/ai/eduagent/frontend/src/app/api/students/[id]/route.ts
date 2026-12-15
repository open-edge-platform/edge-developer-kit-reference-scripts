// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"

export const dynamic = "force-dynamic"

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const payload = await getPayload({ config })
  const body = await request.json()
  const found = await payload.find({
    collection: "students",
    where: { studentId: { equals: id } },
    limit: 1,
  })
  if (found.docs.length === 0)
    return Response.json({ error: "Not found" }, { status: 404 })
  const updated = await payload.update({
    collection: "students",
    id: found.docs[0].id,
    data: body,
  })
  return Response.json(updated)
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const payload = await getPayload({ config })
  // `id` is our custom studentId field (e.g. "STU-1001")
  const found = await payload.find({
    collection: "students",
    where: { studentId: { equals: id } },
    limit: 1,
  })
  if (found.docs.length === 0)
    return Response.json({ error: "Not found" }, { status: 404 })
  await payload.delete({ collection: "students", id: found.docs[0].id })
  return Response.json({ ok: true })
}
