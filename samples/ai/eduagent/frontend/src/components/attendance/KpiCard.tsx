// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { FC } from "react"
import type { LucideIcon } from "lucide-react"

const KpiCard: FC<{
  label: string
  icon: LucideIcon
  iconColor: string
  value: string | number
  valueColor?: string
  sub?: string
}> = ({
  label,
  icon: Icon,
  iconColor,
  value,
  valueColor = "text-[#171c1f]",
  sub,
}) => (
  <div className="bg-white border border-[#dfe3e7] rounded-lg p-4 shadow-sm flex flex-col justify-between">
    <div className="flex justify-between items-start mb-2">
      <span className="text-xs font-semibold tracking-widest text-[#444651] uppercase">
        {label}
      </span>
      <Icon size={18} className={iconColor} />
    </div>
    <div className="flex items-end gap-2">
      <span className={`text-3xl font-bold tracking-tight ${valueColor}`}>
        {value}
      </span>
      {sub && (
        <span className="text-xs font-semibold text-[#444651] mb-1">{sub}</span>
      )}
    </div>
  </div>
)

export default KpiCard
