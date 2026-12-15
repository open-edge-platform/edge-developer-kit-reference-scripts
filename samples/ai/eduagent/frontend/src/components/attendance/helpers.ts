// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { AttendanceRawStatus } from "../../lib/studentStorage"
import type { AttendanceDisplayStatus } from "./types"

export function toDisplayStatus(
  raw: AttendanceRawStatus,
): AttendanceDisplayStatus {
  if (raw === "Late" || raw === "Late With Excuse") return "Late"
  if (raw === "Absence With Excuse") return "Excused"
  if (raw === "Absent") return "Absent"
  return "Present"
}

export function getMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

/** YYYY-MM-DD in the teacher's local time zone (toISOString would give UTC). */
export function localDateStr(date: Date = new Date()): string {
  return `${getMonthKey(date)}-${String(date.getDate()).padStart(2, "0")}`
}

export function formatMonthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number)
  return new Date(y, m - 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  })
}

export function formatDateShort(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })
}

export function formatDateFull(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  })
}

export const filterOptions = ["All", "Present", "Late", "Excused", "Absent"] as const
export type FilterOption = (typeof filterOptions)[number]
