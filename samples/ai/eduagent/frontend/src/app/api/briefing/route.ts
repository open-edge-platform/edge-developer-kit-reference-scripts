// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { buildBriefing } from "../../../lib/scheduler"
import { sendTelegramText } from "../../../lib/telegram"

export const dynamic = "force-dynamic"

/** GET /api/briefing — preview today's briefing; POST sends it to Telegram now. */
export async function GET() {
  return Response.json({ text: await buildBriefing() })
}

export async function POST() {
  const text = await buildBriefing()
  const sent = await sendTelegramText(text)
  return Response.json({ sent, text }, { status: sent ? 200 : 503 })
}
