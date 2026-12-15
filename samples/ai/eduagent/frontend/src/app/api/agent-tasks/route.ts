// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { ensureScheduler } from "../../../lib/scheduler"

export const dynamic = "force-dynamic"

/** GET /api/agent-tasks — recent assistant activity (dismissed items excluded) */
export async function GET() {
  // The sidebar polls this route, so it doubles as the scheduler's start-up hook.
  ensureScheduler()
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "agent-tasks",
    where: { status: { not_equals: "dismissed" } },
    sort: "-updatedAt",
    limit: 200,
    pagination: false,
  })
  return Response.json({ tasks: result.docs })
}

/** PATCH /api/agent-tasks — body: { id, status: "done" | "dismissed" } */
export async function PATCH(request: Request) {
  const { id, status } = (await request.json()) as { id?: unknown; status?: unknown }
  if (typeof id !== "number" || (status !== "done" && status !== "dismissed"))
    return Response.json({ error: "id (number) and status ('done' | 'dismissed') are required" }, { status: 400 })

  const payload = await getPayload({ config })
  const task = await payload.update({
    collection: "agent-tasks",
    id,
    data: { status, completedAt: new Date().toISOString() },
  })
  return Response.json({ task })
}
