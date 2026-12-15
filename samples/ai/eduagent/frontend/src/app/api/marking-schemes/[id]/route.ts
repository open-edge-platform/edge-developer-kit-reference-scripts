// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"

export const dynamic = "force-dynamic"

/** DELETE /api/marking-schemes/[id] */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const payload = await getPayload({ config })
  await payload.delete({ collection: "marking-schemes", id: Number(id) }).catch(() => {})
  return Response.json({ ok: true })
}
