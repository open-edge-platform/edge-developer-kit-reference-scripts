// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { ArrowRight, CalendarCheck } from "lucide-react"
import { formatDateShort } from "../attendance/helpers"
import {
  ATTENDANCE_TARGET,
  CHRONIC_ABSENCE_RATE,
  type DailyAttendance,
} from "./analytics"

const MAX_DAYS = 20
const CHART_HEIGHT = 160

function barColor(rate: number) {
  if (rate >= ATTENDANCE_TARGET) return "bg-[#00236f]"
  if (rate >= CHRONIC_ABSENCE_RATE) return "bg-[#f39461]"
  return "bg-[#ba1a1a]"
}

export default function AttendanceTrendCard({
  daily,
  onViewAttendance,
}: {
  daily: DailyAttendance[]
  onViewAttendance: () => void
}) {
  const days = daily.slice(-MAX_DAYS)
  const labelEvery = Math.max(1, Math.ceil(days.length / 6))

  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-5 flex flex-col">
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-2">
          <CalendarCheck size={18} className="text-[#00236f]" />
          <h2 className="text-base font-semibold text-[#171c1f]">
            Attendance Trend
          </h2>
          <span className="text-xs text-[#757682]">
            last {days.length} recorded day{days.length === 1 ? "" : "s"}
          </span>
        </div>
        <button
          onClick={onViewAttendance}
          className="text-xs font-semibold text-[#00236f] hover:bg-[#f0f4f8] px-2 py-1 rounded flex items-center gap-1 transition-colors"
        >
          Details <ArrowRight size={14} />
        </button>
      </div>
      {days.length === 0 ? (
        <div className="flex-1 min-h-[160px] flex items-center justify-center text-sm text-[#757682]">
          Upload attendance from the Data Hub to see trends.
        </div>
      ) : (
        <>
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
            <div className="relative h-full flex items-end gap-1 z-10">
              {days.map((d) => (
                <div
                  key={d.date}
                  className={`flex-1 rounded-t-sm opacity-85 hover:opacity-100 ${barColor(d.rate)}`}
                  style={{ height: `${Math.max(d.rate, 2)}%` }}
                  title={`${formatDateShort(d.date)}: ${d.rate}% present, ${d.absent} absent of ${d.total}`}
                />
              ))}
            </div>
          </div>
          <div className="pl-9 flex gap-1 mt-1">
            {days.map((d, i) => (
              <span
                key={d.date}
                className="flex-1 text-center text-[10px] text-[#757682] whitespace-nowrap overflow-visible"
              >
                {i % labelEvery === 0 || i === days.length - 1
                  ? formatDateShort(d.date)
                  : ""}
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
        </>
      )}
    </div>
  )
}
