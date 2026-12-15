// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { AttendanceRawStatus, AttendanceStore } from "../../lib/studentStorage"
import type { ReportRecord } from "../../lib/reportEvidence"
import { safeSegment } from "../../lib/safeUrl"
import type { AttStats, BehavioralRatings } from "./types"

export async function loadStudentBehavioral(
  studentId: string,
): Promise<BehavioralRatings | null> {
  try {
    const res = await fetch("/api/behavioral")
    if (!res.ok) return null
    const all = (await res.json()) as Record<
      string,
      Record<string, BehavioralRatings>
    >
    const weeks = Object.values(all)
      .map((w) => w[studentId])
      .filter(Boolean) as BehavioralRatings[]
    if (weeks.length === 0) return null
    const sum = weeks.reduce(
      (acc, w) => ({
        participation: acc.participation + w.participation,
        collaboration: acc.collaboration + w.collaboration,
        discipline: acc.discipline + w.discipline,
        responsibility: acc.responsibility + w.responsibility,
      }),
      { participation: 0, collaboration: 0, discipline: 0, responsibility: 0 },
    )
    const n = weeks.length
    return {
      participation: Math.round(sum.participation / n),
      collaboration: Math.round(sum.collaboration / n),
      discipline: Math.round(sum.discipline / n),
      responsibility: Math.round(sum.responsibility / n),
    }
  } catch {
    return null
  }
}

export function loadStudentAttendance(
  studentId: string,
  store: AttendanceStore,
): AttStats {
  const records = Object.values(store)
    .flat()
    .filter((r) => r.studentId === studentId)
    .map((r) => ({ status: r.status as AttendanceRawStatus }))
  if (records.length === 0)
    return { rate: null, attended: 0, absent: 0, total: 0, recentBars: [] }
  const attended = records.filter(
    (r) =>
      r.status === "Present" ||
      r.status === "Late" ||
      r.status === "Late With Excuse",
  ).length
  return {
    rate: Math.round((attended / records.length) * 100),
    attended,
    absent: records.length - attended,
    total: records.length,
    recentBars: records.slice(-5),
  }
}

export async function fetchReport(
  studentId: string,
  regenerate = false,
): Promise<{ report: ReportRecord | null; error: string | null }> {
  try {
    const path = `/api/reports/generate/${safeSegment(studentId)}`
    if (!regenerate) {
      const cached = await fetch(new Request(path))
      if (cached.ok) {
        const data = (await cached.json()) as { report: ReportRecord | null }
        if (data.report) return { report: data.report, error: null }
      }
    }
    // No stored report yet (or a regenerate request): ask the assistant for a draft
    const res = await fetch(new Request(path, { method: "POST" }))
    const data = (await res.json().catch(() => ({}))) as { report?: ReportRecord | null; error?: string }
    if (!res.ok || !data.report)
      return { report: null, error: data.error ?? `Request failed (${res.status})` }
    return { report: data.report, error: null }
  } catch (err) {
    return { report: null, error: err instanceof Error ? err.message : String(err) }
  }
}

export function attBarColor(status: AttendanceRawStatus): string {
  if (status === "Present") return "bg-[#00236f]"
  if (status === "Late" || status === "Late With Excuse") return "bg-[#f39461]"
  return "bg-[#ffdad6]"
}

export const BAR_HEIGHTS = ["h-4", "h-6", "h-5", "h-7", "h-8"]
