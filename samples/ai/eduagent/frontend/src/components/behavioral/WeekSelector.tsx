// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { ChevronLeft, ChevronRight } from "lucide-react"
import { formatWeekLabel } from "./helpers"

export default function WeekSelector({
  weekKey,
  onShiftWeek,
}: {
  weekKey: string
  onShiftWeek: (delta: number) => void
}) {
  return (
    <div className="flex items-center gap-1 bg-white border border-[#c5c5d3] rounded-lg px-2 py-1.5 shadow-sm">
      <button
        onClick={() => onShiftWeek(-1)}
        className="p-1 hover:text-[#00236f] transition-colors"
      >
        <ChevronLeft size={18} />
      </button>
      <span className="text-xs font-semibold text-[#171c1f] min-w-[200px] text-center">
        {formatWeekLabel(weekKey)}
      </span>
      <button
        onClick={() => onShiftWeek(1)}
        className="p-1 hover:text-[#00236f] transition-colors"
      >
        <ChevronRight size={18} />
      </button>
    </div>
  )
}
