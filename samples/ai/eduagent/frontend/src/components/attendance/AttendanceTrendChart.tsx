// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { FC } from "react"
import { Info } from "lucide-react"
import { formatDateShort } from "./helpers"

const BAR_AREA_PX = 184
const BAR_MIN_WIDTH_PX = 28
const TOP_PAD_PX = 12
const TICKS = [
  { label: "100%", top: TOP_PAD_PX },
  { label: "75%", top: TOP_PAD_PX + BAR_AREA_PX * 0.25 },
  { label: "50%", top: TOP_PAD_PX + BAR_AREA_PX * 0.5 },
  { label: "25%", top: TOP_PAD_PX + BAR_AREA_PX * 0.75 },
]

const dayParts = (dateStr: string) => {
  const [y, m, d] = dateStr.split("-").map(Number)
  return {
    month: m,
    day: d,
    monthLabel: new Date(y, m - 1, d).toLocaleDateString("en-US", {
      month: "short",
    }),
  }
}

const AttendanceTrendChart: FC<{
  chartData: { day: string; rate: number }[]
}> = ({ chartData }) => {
  if (chartData.length === 0) {
    return (
      <div className="bg-white border border-[#dfe3e7] rounded-lg shadow-sm p-4 flex flex-col h-full min-h-[200px] items-center justify-center text-sm text-[#444651]">
        No attendance data uploaded this month.
      </div>
    )
  }
  return (
    <div className="bg-white border border-[#dfe3e7] rounded-lg shadow-sm p-4 flex flex-col h-full">
      <div className="flex justify-between items-center border-b border-[#dfe3e7] pb-3 mb-4">
        <h3 className="text-sm font-semibold text-[#171c1f]">
          Daily Attendance Rate
        </h3>
      </div>
      <div className="relative">
        {TICKS.map(({ label, top }) => (
          <div key={label}>
            <span
              className="absolute left-0 w-10 -translate-y-1/2 text-xs text-[#757682]"
              style={{ top }}
            >
              {label}
            </span>
            <div
              className="absolute left-10 right-0 h-px bg-[#dfe3e7]"
              style={{ top }}
            />
          </div>
        ))}
        <div
          className="absolute left-10 right-0 h-px bg-[#c5c5d3]"
          style={{ top: TOP_PAD_PX + BAR_AREA_PX }}
        />
        <div className="ml-10 overflow-x-auto relative z-10">
          <div style={{ minWidth: chartData.length * BAR_MIN_WIDTH_PX }}>
            <div
              className="flex items-end gap-1"
              style={{ height: BAR_AREA_PX, marginTop: TOP_PAD_PX }}
            >
              {chartData.map(({ day, rate }) => (
                <div
                  key={day}
                  className={`flex-1 rounded-t-sm opacity-80 ${rate >= 85 ? "bg-[#00236f]" : "bg-[#ffdad6]"}`}
                  style={{
                    height: `${Math.max((rate / 100) * BAR_AREA_PX, 3)}px`,
                  }}
                  title={`${formatDateShort(day)}: ${Math.round(rate)}%`}
                />
              ))}
            </div>
            <div className="flex gap-1 mt-1 pb-1">
              {chartData.map(({ day }, i) => {
                const cur = dayParts(day)
                const showMonth =
                  i === 0 || dayParts(chartData[i - 1].day).month !== cur.month
                return (
                  <div
                    key={day}
                    className="flex-1 text-center text-xs leading-tight text-[#444651]"
                  >
                    <div className="font-medium">{cur.day}</div>
                    <div className="h-3 text-[10px] text-[#757682]">
                      {showMonth ? cur.monthLabel : ""}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 pt-4 border-t border-[#dfe3e7] flex items-center gap-2 text-xs text-[#444651]">
        <Info size={14} className="text-[#757682] shrink-0" />
        <span>
          Bars below 85% are highlighted in red. Each bar = one uploaded day.
        </span>
      </div>
    </div>
  )
}

export default AttendanceTrendChart
