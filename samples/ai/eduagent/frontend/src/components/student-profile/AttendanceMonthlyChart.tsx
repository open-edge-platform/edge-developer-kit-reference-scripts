// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import {
  ATTENDANCE_TARGET,
  CHRONIC_ABSENCE_RATE,
} from "../dashboard/analytics"
import type { MonthlyAttEntry } from "./types"

const CHART_HEIGHT = 160

function barColor(rate: number) {
  if (rate >= ATTENDANCE_TARGET) return "bg-[#00236f]"
  if (rate >= CHRONIC_ABSENCE_RATE) return "bg-[#f39461]"
  return "bg-[#ba1a1a]"
}

export const AttendanceMonthlyChart: React.FC<{
  data: MonthlyAttEntry[]
}> = ({ data }) => {
  if (data.length === 0)
    return (
      <p className="text-sm text-[#757682] text-center py-8">
        No monthly attendance data yet.
      </p>
    )

  return (
    <div>
      <div className="relative pl-9" style={{ height: CHART_HEIGHT }}>
        {[100, 75, 50, 25, 0].map((v) => (
          <div
            key={v}
            className="absolute left-0 right-0 flex items-center"
            style={{ bottom: `${v}%`, transform: "translateY(50%)" }}
          >
            <span className="w-8 text-[10px] text-[#757682] text-right pr-1">
              {v}%
            </span>
            <div className="flex-1 h-px bg-[#eaeef2]" />
          </div>
        ))}
        <div
          className="absolute left-9 right-0 border-t border-dashed border-[#1b6d3a] z-20"
          style={{ bottom: `${ATTENDANCE_TARGET}%` }}
          title={`Target ${ATTENDANCE_TARGET}%`}
        />
        <div className="relative h-full flex items-end gap-2 z-10">
          {data.map((d) => (
            <div
              key={d.monthKey}
              className="flex-1 h-full flex flex-col items-center justify-end"
              title={`${d.monthLabel}: ${d.rate}%`}
            >
              <div
                className={`w-full max-w-10 rounded-t-sm opacity-85 hover:opacity-100 ${barColor(d.rate)}`}
                style={{ height: `${Math.max(d.rate, 2)}%` }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="pl-9 flex gap-2 mt-1">
        {data.map((d) => (
          <span
            key={d.monthKey}
            className="flex-1 text-center text-[10px] text-[#757682] whitespace-nowrap"
          >
            {d.monthLabel}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 mt-3 text-[11px] text-[#444651]">
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#00236f]" /> ≥
          {ATTENDANCE_TARGET}%
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#f39461]" />
          {CHRONIC_ABSENCE_RATE}–{ATTENDANCE_TARGET - 1}%
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#ba1a1a]" /> &lt;
          {CHRONIC_ABSENCE_RATE}%
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 border-t border-dashed border-[#1b6d3a]" />
          Target
        </span>
      </div>
    </div>
  )
}
