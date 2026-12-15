// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { loadAttendanceStore } from "../../lib/studentStorage"
import type { AttStats, BehavioralRatings } from "./types"

export const CIRCUMFERENCE = 251.2 // 2 * pi * 40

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

export async function loadStudentAttendance(
  studentId: string,
): Promise<AttStats> {
  const store = await loadAttendanceStore()
  const records = Object.values(store)
    .flat()
    .filter((r) => r.studentId === studentId)
  if (records.length === 0)
    return Promise.resolve({
      rate: null,
      presentDays: 0,
      absentDays: 0,
      total: 0,
    })
  const present = records.filter(
    (r) =>
      r.status === "Present" ||
      r.status === "Late" ||
      r.status === "Late With Excuse",
  ).length
  const absent = records.length - present
  return {
    rate: Math.round((present / records.length) * 100),
    presentDays: present,
    absentDays: absent,
    total: records.length,
  }
}

export function ratingLabel(v: number): string {
  if (v >= 4) return "Exemplary"
  if (v >= 3) return "Consistent"
  if (v >= 2) return "Developing"
  return "Needs Support"
}
