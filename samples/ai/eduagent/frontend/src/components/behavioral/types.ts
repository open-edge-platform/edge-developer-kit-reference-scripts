// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export type Category =
  | "participation"
  | "collaboration"
  | "discipline"
  | "responsibility"

export interface StudentRatings {
  participation: number
  collaboration: number
  discipline: number
  responsibility: number
}

export interface BehavioralStudent {
  id: string
  numericId: string
  name: string
  ratings: StudentRatings
}
