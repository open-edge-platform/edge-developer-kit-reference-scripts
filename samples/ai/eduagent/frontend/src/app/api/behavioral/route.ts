// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { onDataChanged } from "../../../lib/agentTasks"

export const dynamic = "force-dynamic"

/** GET /api/behavioral — returns Record<weekKey, Record<studentId, ratings>> */
export async function GET() {
  const payload = await getPayload({ config })
  const result = await payload.find({ collection: "behavioral", limit: 100000 })
  const all: Record<string, Record<string, object>> = {}
  for (const doc of result.docs) {
    const wk = doc.weekKey as string
    const sid = doc.studentId as string
    if (!all[wk]) all[wk] = {}
    all[wk][sid] = {
      participation: doc.participation,
      collaboration: doc.collaboration,
      discipline: doc.discipline,
      responsibility: doc.responsibility,
    }
  }
  return Response.json(all)
}

/** POST /api/behavioral — body: { weekKey, ratingsMap: Record<studentId, ratings> }
 *  Replaces the week's ratings for the posted students. */
export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const { weekKey, ratingsMap } = (await request.json()) as {
    weekKey: string
    ratingsMap: Record<
      string,
      { participation: number; collaboration: number; discipline: number; responsibility: number }
    >
  }
  const existing = await payload.find({
    collection: "behavioral",
    where: {
      and: [{ weekKey: { equals: weekKey } }, { studentId: { in: Object.keys(ratingsMap) } }],
    },
    limit: 10000,
  })
  await Promise.all(
    existing.docs.map((d) => payload.delete({ collection: "behavioral", id: d.id })),
  )
  await Promise.all(
    Object.entries(ratingsMap).map(([studentId, ratings]) =>
      payload.create({
        collection: "behavioral",
        data: { studentId, weekKey, ...ratings },
      }),
    ),
  )
  onDataChanged("behavioral", "save").catch(() => { })
  return Response.json({ ok: true })
}
