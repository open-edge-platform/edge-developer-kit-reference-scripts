// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export type BehavioralRatings = {
  participation: number
  collaboration: number
  discipline: number
  responsibility: number
}

export type AttStats = {
  rate: number | null
  presentDays: number
  absentDays: number
  total: number
}

export interface WeeklyBehavioralEntry {
  weekKey: string
  weekLabel: string
  participation: number
  collaboration: number
  discipline: number
  responsibility: number
}

export interface MonthlyAttEntry {
  monthKey: string
  monthLabel: string
  rate: number
}
