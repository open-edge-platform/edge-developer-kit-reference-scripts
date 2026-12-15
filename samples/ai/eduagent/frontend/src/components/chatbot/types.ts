// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export interface Message {
  id: number
  role: "user" | "bot"
  content: string
  reasoning?: string
  agentsUsed?: string[]
  time: string
}

export type StudentEntry = { studentId: string; fullName: string }
