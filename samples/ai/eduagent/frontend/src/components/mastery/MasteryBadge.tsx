// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { FC, ReactNode } from "react"
import { CheckCircle2, Target, XCircle } from "lucide-react"
import type { MasteryStatus } from "../../lib/studentStorage"

const MasteryBadge: FC<{ status: MasteryStatus }> = ({ status }) => {
  const styles: Record<MasteryStatus, { cls: string; icon: ReactNode }> = {
    Mastered: {
      cls: "bg-[#d3e4fe] text-[#0b1c30]",
      icon: <CheckCircle2 size={12} />,
    },
    "Next Target": {
      cls: "bg-[#ffdbcb] text-[#341100]",
      icon: <Target size={12} />,
    },
    "Not Yet Achieved": {
      cls: "bg-[#eaeef2] text-[#444651]",
      icon: <XCircle size={12} />,
    },
  }
  const { cls, icon } = styles[status]
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold tracking-wide ${cls}`}
    >
      {icon}
      {status}
    </span>
  )
}

export default MasteryBadge
