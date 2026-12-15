// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { AlertTriangle, TrendingUp } from "lucide-react"
import { attBarColor, BAR_HEIGHTS } from "./helpers"
import type { AttStats } from "./types"

export default function AttendanceOverview({
  attStats,
}: {
  attStats: AttStats
}) {
  return (
    <div>
      <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-3 border-b border-[#dfe3e7] pb-2">
        Attendance Overview
      </h4>
      {attStats.rate !== null ? (
        <div className="space-y-2">
          <div className="flex items-end justify-between">
            <div>
              <span className="text-2xl font-bold text-[#00236f]">
                {attStats.rate}%
              </span>
              <span className="text-sm ml-2 text-[#444651]">Rate</span>
              <div className="text-sm text-[#444651] mt-1">
                {attStats.absent} Absence{attStats.absent !== 1 ? "s" : ""} /{" "}
                {attStats.total} Days
              </div>
            </div>
            <div className="h-8 flex items-end gap-1 pb-1">
              {attStats.recentBars.map((bar, i) => (
                <div
                  key={i}
                  className={`w-2 rounded-t-sm ${BAR_HEIGHTS[i] ?? "h-5"} ${attBarColor(bar.status)}`}
                />
              ))}
            </div>
          </div>
          {attStats.rate >= 90 ? (
            <p className="text-xs text-[#006A60] flex items-center gap-1">
              <TrendingUp size={12} />
              Good attendance record
            </p>
          ) : (
            <p className="text-xs text-[#ba1a1a] flex items-center gap-1">
              <AlertTriangle size={12} />
              Below 90% - follow-up recommended
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-[#757682]">
          No attendance records for this student.
        </p>
      )}
    </div>
  )
}
