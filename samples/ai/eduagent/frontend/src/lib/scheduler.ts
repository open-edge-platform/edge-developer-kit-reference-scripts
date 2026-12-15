// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { CLASS_DOMAINS, failOrphanedTasks, queueClassInsight, queueEarlyWarning } from "./agentTasks"
import { loadAssistantSettings, loadSchedulerState, type AssistantSettings } from "./assistantSettings"
import { sendTelegramText } from "./telegram"

// Server-only: runs the assistants on the teacher's schedule while the app server is up.

const TICK_MS = 5 * 60_000
const state = globalThis as unknown as { __eduScheduler?: ReturnType<typeof setInterval>; __eduTickRunning?: boolean }

const dateStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** The most recent moment the schedule should have fired at or before *now*. */
function lastSlot(
  s: Pick<AssistantSettings, "scheduleHour" | "scheduleFrequency" | "scheduleWeekday">,
  now: Date,
): Date {
  const hour = s.scheduleHour
  const slot = new Date(now)
  slot.setHours(hour, 0, 0, 0)
  const freq = s.scheduleFrequency
  if (freq === "daily") {
    if (slot > now) slot.setDate(slot.getDate() - 1)
  } else if (freq === "weekly") {
    const back = (slot.getDay() - s.scheduleWeekday + 7) % 7
    slot.setDate(slot.getDate() - back)
    if (slot > now) slot.setDate(slot.getDate() - 7)
  } else {
    slot.setDate(1)
    if (slot > now) slot.setMonth(slot.getMonth() - 1)
  }
  return slot
}

async function runScheduledInsights() {
  for (const domain of CLASS_DOMAINS) await queueClassInsight(domain, "schedule")
  await queueEarlyWarning("schedule")
}

export async function buildBriefing(now = new Date()): Promise<string> {
  const payload = await getPayload({ config })
  const pending = await payload.find({
    collection: "agent-tasks",
    where: { status: { equals: "needs_review" } },
    limit: 500,
    pagination: false,
  })

  const lines = [`EduAgent briefing for ${now.toLocaleDateString("en-MY", { weekday: "long", day: "numeric", month: "long" })}`]
  const alerts = pending.docs.filter((t) => t.kind.startsWith("alert:")).length
  lines.push("", `Students flagged: ${alerts} · Items waiting for review: ${pending.docs.length - alerts}`)
  return lines.join("\n")
}

async function tick() {
  if (state.__eduTickRunning) return
  state.__eduTickRunning = true
  try {
    const settings = await loadAssistantSettings()
    const state = await loadSchedulerState()
    const payload = await getPayload({ config })
    const now = new Date()

    if (settings.scheduleEnabled) {
      const slot = lastSlot(settings, now)
      const last = state.lastScheduledRun ? new Date(state.lastScheduledRun) : null
      if (!last || last < slot) {
        await payload.updateGlobal({ slug: "assistant-settings", data: { lastScheduledRun: now.toISOString() } })
        await runScheduledInsights()
      }
    }

    const today = dateStr(now)
    if (settings.briefingEnabled && state.lastBriefingDate !== today && now.getHours() >= settings.scheduleHour) {
      await payload.updateGlobal({ slug: "assistant-settings", data: { lastBriefingDate: today } })
      await sendTelegramText(await buildBriefing(now))
    }
  } finally {
    state.__eduTickRunning = false
  }
}

/** Start the background schedule once per server process. */
export function ensureScheduler() {
  if (state.__eduScheduler) return
  state.__eduScheduler = setInterval(() => void tick().catch(() => { }), TICK_MS)
  failOrphanedTasks()
    .catch(() => { })
    .then(() => tick())
    .catch(() => { })
}
