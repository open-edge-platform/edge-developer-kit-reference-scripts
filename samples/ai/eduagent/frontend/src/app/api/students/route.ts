// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
export const dynamic = "force-dynamic"

export async function GET() {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "students",
    limit: 10000,
    sort: "studentId",
  })
  return Response.json(result.docs)
}

export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const body = await request.json()
  const doc = await payload.create({ collection: "students", data: body })
  return Response.json(doc)
}
