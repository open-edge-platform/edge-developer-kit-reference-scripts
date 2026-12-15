// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"

export const dynamic = "force-dynamic"

/** DELETE /api/exam-records/[id] — delete by recordId */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const payload = await getPayload({ config })

  const existing = await payload.find({
    collection: "exam-records",
    where: { recordId: { equals: id } },
    limit: 1,
  })

  if (existing.docs.length > 0 && existing.docs[0]) {
    await payload.delete({
      collection: "exam-records",
      id: existing.docs[0].id,
    })
  }

  return Response.json({ ok: true })
}
