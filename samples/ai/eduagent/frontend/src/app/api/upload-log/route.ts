// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"

export const dynamic = "force-dynamic"

export async function GET() {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "upload-log",
    limit: 200,
    sort: "-createdAt",
  })
  return Response.json(
    result.docs.map((d) => ({
      id: d.id,
      fileName: d.fileName,
      type: d.type,
      displayDateTime: d.displayDateTime,
      attendanceDate: d.attendanceDate,
      status: d.status,
      recordCount: d.recordCount,
      flagDetail: d.flagDetail,
      isFlagged: d.isFlagged ?? false,
    })),
  )
}

export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const body = await request.json()
  await payload.create({ collection: "upload-log", data: body })
  return Response.json({ ok: true })
}
