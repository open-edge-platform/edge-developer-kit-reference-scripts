// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { FC } from "react"
import type { LucideIcon } from "lucide-react"

const KpiCard: FC<{
  label: string
  value: string | number
  sub: string
  icon: LucideIcon
  iconColor: string
  valueColor?: string
  accent?: string
}> = ({
  label,
  value,
  sub,
  icon: Icon,
  iconColor,
  valueColor = "text-[#171c1f]",
  accent,
}) => (
  <div
    className={`bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-6 flex flex-col justify-between ${accent ?? ""}`}
  >
    <div className="flex items-center justify-between mb-2">
      <span className="text-xs font-semibold tracking-widest text-[#444651] uppercase">
        {label}
      </span>
      <Icon size={18} className={iconColor} />
    </div>
    <div className="mt-4">
      <span className={`text-3xl font-bold tracking-tight ${valueColor}`}>
        {value}
      </span>
      <span className="text-xs font-semibold text-[#444651] ml-2">{sub}</span>
    </div>
  </div>
)

export default KpiCard
