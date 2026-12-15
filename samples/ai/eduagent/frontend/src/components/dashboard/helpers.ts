// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { AttendanceRawStatus } from "../../lib/studentStorage"

export function isAttended(status: AttendanceRawStatus): boolean {
  return (
    status === "Present" || status === "Late" || status === "Late With Excuse"
  )
}
