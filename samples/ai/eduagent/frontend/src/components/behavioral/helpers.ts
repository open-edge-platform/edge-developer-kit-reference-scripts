// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { Category } from "./types"

export function getWeekKey(date: Date): string {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7))
  const jan4 = new Date(d.getFullYear(), 0, 4)
  const weekNum =
    1 +
    Math.round(
      ((d.getTime() - jan4.getTime()) / 86400000 -
        3 +
        ((jan4.getDay() + 6) % 7)) /
        7,
    )
  return `${d.getFullYear()}-W${String(weekNum).padStart(2, "0")}`
}

function getWeekDates(weekKey: string): {
  start: Date
  end: Date
  num: number
} {
  const [yearStr, weekStr] = weekKey.split("-W")
  const year = parseInt(yearStr)
  const week = parseInt(weekStr)
  const jan4 = new Date(year, 0, 4)
  const jan4Day = (jan4.getDay() + 6) % 7
  const monday = new Date(jan4)
  monday.setDate(jan4.getDate() - jan4Day + (week - 1) * 7)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return { start: monday, end: sunday, num: week }
}

export function formatWeekLabel(weekKey: string): string {
  const { start, end, num } = getWeekDates(weekKey)
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
  return `Week ${num} \u00b7 ${fmt(start)} \u2013 ${fmt(end)}`
}

export function shiftWeek(weekKey: string, delta: number): string {
  const { start } = getWeekDates(weekKey)
  const d = new Date(start)
  d.setDate(d.getDate() + delta * 7)
  return getWeekKey(d)
}

export const behavioralCategories: { key: Category; label: string }[] = [
  { key: "participation", label: "Participation" },
  { key: "collaboration", label: "Collaboration" },
  { key: "discipline", label: "Discipline" },
  { key: "responsibility", label: "Responsibility" },
]
