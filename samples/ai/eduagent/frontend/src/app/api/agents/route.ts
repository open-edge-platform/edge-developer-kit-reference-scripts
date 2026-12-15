// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { GATEWAY_URL } from "../../../lib/assistants"

export const dynamic = "force-dynamic"

/** GET /api/agents — profiles of the workflow assistants from the backend */
export async function GET() {
  try {
    const res = await fetch(`${GATEWAY_URL}/agents`, { signal: AbortSignal.timeout(5_000) })
    if (!res.ok) return Response.json({ assistants: [], online: false }, { status: 502 })
    const data = (await res.json()) as { assistants: unknown[] }
    return Response.json({ assistants: data.assistants, online: true })
  } catch {
    return Response.json({ assistants: [], online: false }, { status: 502 })
  }
}
