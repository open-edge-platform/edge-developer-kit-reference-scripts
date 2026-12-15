// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { FC } from "react"
import type { AttendanceDisplayStatus } from "./types"

const StatusBadge: FC<{ status: AttendanceDisplayStatus }> = ({ status }) => {
  const styles: Record<AttendanceDisplayStatus, string> = {
    Present: "bg-[#dcfce7] text-[#166534]",
    Absent: "bg-[#ffdad6] text-[#93000a]",
    Late: "bg-[#ffedd5] text-[#9a3412]",
    Excused: "bg-[#e0f2fe] text-[#0369a1]",
  }
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tracking-wide ${styles[status]}`}
    >
      {status}
    </span>
  )
}

export default StatusBadge
