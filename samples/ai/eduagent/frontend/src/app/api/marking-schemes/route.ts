// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import demoQuestions from "../../../lib/ai-exam-marking/demo-questions.json"

export const dynamic = "force-dynamic"

/** GET /api/marking-schemes — saved marking schemes, newest first */
export async function GET() {
  const payload = await getPayload({ config })
  let result = await payload.find({
    collection: "marking-schemes",
    sort: "-updatedAt",
    limit: 500,
    pagination: false,
  })

  // First use: provide the bundled sample as a saved scheme.
  if (result.totalDocs === 0) {
    await payload.create({
      collection: "marking-schemes",
      data: {
        name: "Sample Paper",
        subject: "Business",
        entriesJson: JSON.stringify(Object.values(demoQuestions)),
      },
    })
    result = await payload.find({
      collection: "marking-schemes",
      sort: "-updatedAt",
      limit: 500,
      pagination: false,
    })
  }

  return Response.json(
    result.docs.map((d) => ({
      id: String(d.id),
      name: d.name,
      subject: d.subject || "",
      updatedAt: d.updatedAt,
      entries: JSON.parse(d.entriesJson || "[]"),
    })),
  )
}

/** POST /api/marking-schemes — create, or overwrite when `id` is given */
export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const body = (await request.json()) as {
    id?: string
    name?: string
    subject?: string
    entries?: unknown[]
  }

  const name = body.name?.trim()
  if (!name || !Array.isArray(body.entries) || body.entries.length === 0) {
    return Response.json({ error: "name and at least one question are required" }, { status: 400 })
  }

  const data = {
    name,
    subject: body.subject?.trim() ?? "",
    entriesJson: JSON.stringify(body.entries),
  }

  const doc = body.id
    ? await payload.update({ collection: "marking-schemes", id: Number(body.id), data })
    : await payload.create({ collection: "marking-schemes", data })

  return Response.json({
    id: String(doc.id),
    name: doc.name,
    subject: doc.subject || "",
    updatedAt: doc.updatedAt,
    entries: body.entries,
  })
}
