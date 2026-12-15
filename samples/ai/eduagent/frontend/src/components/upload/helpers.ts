// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export function formatDateTime(date: Date): string {
  const datePart = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
  const timePart = date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
  return `${datePart} • ${timePart}`
}
