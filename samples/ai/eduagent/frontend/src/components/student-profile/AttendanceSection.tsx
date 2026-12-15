// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { CalendarDays } from "lucide-react"
import { AttendanceMonthlyChart } from "./AttendanceMonthlyChart"
import { CIRCUMFERENCE } from "./helpers"
import type { AttStats, MonthlyAttEntry } from "./types"

export default function AttendanceSection({
  attStats,
  monthlyAttendance,
}: {
  attStats: AttStats
  monthlyAttendance: MonthlyAttEntry[]
}) {
  const dashOffset =
    attStats.rate !== null
      ? CIRCUMFERENCE * (1 - attStats.rate / 100)
      : CIRCUMFERENCE

  return (
    <section className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-[#c5c5d3] bg-[#f0f4f8] flex items-center gap-2">
        <CalendarDays size={16} className="text-[#00236f]" />
        <div>
          <h3 className="text-sm font-semibold text-[#00236f]">Attendance</h3>
          <p className="text-xs text-[#444651]">
            Rate overview &amp; monthly breakdown
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#c5c5d3]/40">
        {/* Summary */}
        <div className="p-6 flex flex-col items-center justify-center gap-4">
          <div className="relative w-28 h-28">
            <svg
              className="w-full h-full transform -rotate-90"
              viewBox="0 0 100 100"
            >
              <circle
                cx="50"
                cy="50"
                fill="transparent"
                r="40"
                stroke="#dfe3e7"
                strokeWidth="8"
              />
              <circle
                cx="50"
                cy="50"
                fill="transparent"
                r="40"
                stroke="#00236f"
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
                strokeWidth="8"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-bold text-[#00236f]">
                {attStats.rate !== null ? `${attStats.rate}%` : "-"}
              </span>
            </div>
          </div>
          {attStats.total > 0 ? (
            <div className="grid grid-cols-3 gap-3 w-full text-center">
              <div className="bg-[#f0f4f8] rounded-lg p-2">
                <p className="text-[10px] font-semibold text-[#757682] uppercase">
                  Present
                </p>
                <p className="text-sm font-bold text-[#2e7d32]">
                  {attStats.presentDays}d
                </p>
              </div>
              <div className="bg-[#f0f4f8] rounded-lg p-2">
                <p className="text-[10px] font-semibold text-[#757682] uppercase">
                  Absent
                </p>
                <p className="text-sm font-bold text-[#ba1a1a]">
                  {attStats.absentDays}d
                </p>
              </div>
              <div className="bg-[#f0f4f8] rounded-lg p-2">
                <p className="text-[10px] font-semibold text-[#757682] uppercase">
                  Total
                </p>
                <p className="text-sm font-bold text-[#171c1f]">
                  {attStats.total}d
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#757682]">No records yet.</p>
          )}
        </div>
        {/* Monthly chart */}
        <div className="p-6 flex flex-col justify-center">
          <p className="text-xs font-semibold text-[#444651] uppercase tracking-wider mb-3">
            Monthly Rate
          </p>
          <AttendanceMonthlyChart data={monthlyAttendance} />
        </div>
      </div>
    </section>
  )
}
