// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { GATEWAY_URL } from "./assistants"

// Server-only: assistant settings are defined in the backend SKILL.md files and read via GET /agents.

export type AssistantSettings = {
  classMonitorAutoRun: boolean
  scheduleEnabled: boolean
  scheduleFrequency: "daily" | "weekly" | "monthly"
  scheduleHour: number
  scheduleWeekday: number
  briefingEnabled: boolean
  reportAudience: "parent" | "teacher"
}

const DEFAULTS: AssistantSettings = {
  classMonitorAutoRun: true,
  scheduleEnabled: false,
  scheduleFrequency: "weekly",
  scheduleHour: 6,
  scheduleWeekday: 1,
  briefingEnabled: false,
  reportAudience: "parent",
}

type Profiles = { assistants: { name: string; settings?: Record<string, unknown> }[] }

/** Settings from the backend; falls back to defaults when the gateway is unreachable. */
export async function loadAssistantSettings(): Promise<AssistantSettings> {
  try {
    const res = await fetch(`${GATEWAY_URL}/agents`, { cache: "no-store", signal: AbortSignal.timeout(5_000) })
    if (!res.ok) return DEFAULTS
    const { assistants } = (await res.json()) as Profiles
    const of = (name: string) => assistants.find((a) => a.name === name)?.settings ?? {}
    const insight = of("insight")
    return {
      classMonitorAutoRun: (insight.auto_run as boolean) ?? DEFAULTS.classMonitorAutoRun,
      scheduleEnabled: (insight.schedule_enabled as boolean) ?? DEFAULTS.scheduleEnabled,
      scheduleFrequency: (insight.schedule_frequency as AssistantSettings["scheduleFrequency"]) ?? DEFAULTS.scheduleFrequency,
      scheduleHour: (insight.schedule_hour as number) ?? DEFAULTS.scheduleHour,
      scheduleWeekday: (insight.schedule_weekday as number) ?? DEFAULTS.scheduleWeekday,
      briefingEnabled: (insight.briefing_enabled as boolean) ?? DEFAULTS.briefingEnabled,
      reportAudience: (of("report").audience as AssistantSettings["reportAudience"]) ?? DEFAULTS.reportAudience,
    }
  } catch {
    return DEFAULTS
  }
}

/** Runtime bookkeeping for the scheduler (not a setting). */
export async function loadSchedulerState() {
  return (await getPayload({ config })).findGlobal({ slug: "assistant-settings" })
}
