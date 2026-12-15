// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"

export const dynamic = "force-dynamic"

/** DELETE /api/observations/[studentId]/[id] — deletes one observation by Payload doc id */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ studentId: string; id: string }> },
) {
  const { id } = await params
  const payload = await getPayload({ config })
  await payload.delete({ collection: "observations", id: parseInt(id, 10) as unknown as string })
  return Response.json({ ok: true })
}
