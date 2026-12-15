// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { AttendanceRawStatus } from "../../lib/studentStorage"

export type BehavioralRatings = {
  participation: number
  collaboration: number
  discipline: number
  responsibility: number
}

export type AttStats = {
  rate: number | null
  attended: number
  absent: number
  total: number
  recentBars: { status: AttendanceRawStatus }[]
}

export type ApprovalState = "pending" | "approved"
