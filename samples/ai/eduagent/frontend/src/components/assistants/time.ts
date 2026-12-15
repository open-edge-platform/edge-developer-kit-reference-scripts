// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export function timeAgo(iso: string | null | undefined, now: number): string {
  if (!iso) return ""
  const mins = Math.round((now - new Date(iso).getTime()) / 60_000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  return `${Math.round(hours / 24)} d ago`
}
