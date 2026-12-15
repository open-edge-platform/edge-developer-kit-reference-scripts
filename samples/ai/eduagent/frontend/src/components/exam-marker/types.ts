// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { LLMResultEntry } from "../../lib/ai-exam-marking/types"

export type GradingEntry = {
  id: string
  studentName?: string
  studentId?: string
  uploadedImage: string
  annotatedImage: string
  overlayImage?: string
  ocrText?: string
  llmResults?: LLMResultEntry[]
  isProcessing: boolean
  processingStep?: string
  error?: string
  reviewed?: boolean
}

export type Tab = "define" | "bbox" | "grading" | "history" | "dashboard"
