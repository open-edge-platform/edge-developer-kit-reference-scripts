// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type {
  MasteryAssessment,
  StudentMasteryResult,
} from "../../lib/studentStorage"
import { ratingLabel } from "./helpers"
import type { AttStats, BehavioralRatings } from "./types"

export default function QuickStats({
  attStats,
  behavioral,
  studentAssessments,
  mastery,
}: {
  attStats: AttStats
  behavioral: BehavioralRatings | null
  studentAssessments: MasteryAssessment[]
  mastery: StudentMasteryResult[]
}) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {/* Attendance */}
      <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-4 flex flex-col gap-2">
        <span className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider">
          Attendance
        </span>
        <span
          className={`text-2xl font-bold ${
            attStats.rate === null
              ? "text-[#757682]"
              : attStats.rate >= 90
                ? "text-[#2e7d32]"
                : attStats.rate >= 75
                  ? "text-[#f39461]"
                  : "text-[#ba1a1a]"
          }`}
        >
          {attStats.rate !== null ? `${attStats.rate}%` : "-"}
        </span>
        {attStats.total > 0 && (
          <div className="w-full h-1 bg-[#dfe3e7] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{
                width: `${attStats.rate ?? 0}%`,
                backgroundColor:
                  (attStats.rate ?? 0) >= 90
                    ? "#2e7d32"
                    : (attStats.rate ?? 0) >= 75
                      ? "#f39461"
                      : "#ba1a1a",
              }}
            />
          </div>
        )}
        <span className="text-xs text-[#444651]">
          {attStats.total > 0
            ? `${attStats.presentDays}/${attStats.total} days`
            : "No data"}
        </span>
      </div>

      {/* Behavior */}
      <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-4 flex flex-col gap-2">
        <span className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider">
          Behavior
        </span>
        {behavioral ? (
          <>
            <span className="text-2xl font-bold text-[#00236f]">
              {ratingLabel(
                Math.round(
                  (behavioral.participation +
                    behavioral.collaboration +
                    behavioral.discipline +
                    behavioral.responsibility) /
                    4,
                ),
              )}
            </span>
            <div className="flex gap-0.5">
              {[1, 2, 3, 4].map((i) => {
                const avg = Math.round(
                  (behavioral.participation +
                    behavioral.collaboration +
                    behavioral.discipline +
                    behavioral.responsibility) /
                    4,
                )
                return (
                  <div
                    key={i}
                    className={`flex-1 h-1 rounded-full ${i <= avg ? "bg-[#00236f]" : "bg-[#dfe3e7]"}`}
                  />
                )
              })}
            </div>
            <span className="text-xs text-[#444651]">
              avg across all weeks
            </span>
          </>
        ) : (
          <>
            <span className="text-2xl font-bold text-[#757682]">-</span>
            <span className="text-xs text-[#757682]">No data</span>
          </>
        )}
      </div>

      {/* Overall Level */}
      <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-4 flex flex-col gap-2">
        <span className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider">
          Overall Level
        </span>
        {studentAssessments.length > 0 ? (
          <div className="flex flex-col gap-2 mt-1">
            {studentAssessments.map((a) => {
              const levelNum =
                parseInt(a.overallLevel.replace(/\D/g, ""), 10) || 0
              return (
                <div
                  key={`${a.subject}-${a.term}`}
                  className="flex items-center justify-between gap-2"
                >
                  <span
                    className={`text-2xl font-bold shrink-0 ${
                      levelNum >= 4
                        ? "text-[#00236f]"
                        : levelNum === 3
                          ? "text-[#505f76]"
                          : "text-[#ba1a1a]"
                    }`}
                  >
                    {a.overallLevel}
                  </span>
                  <span className="text-xs text-[#444651] text-right truncate">
                    {a.subject}
                    {a.term ? ` · ${a.term}` : ""}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <>
            <span className="text-2xl font-bold text-[#757682]">-</span>
            <span className="text-xs text-[#757682]">No data</span>
          </>
        )}
      </div>

      {/* Exam Grade */}
      <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-4 flex flex-col gap-2">
        <span className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider">
          Exam Grade
        </span>
        {mastery.length > 0 ? (
          <>
            <span className="text-2xl font-bold text-[#171c1f]">
              {mastery[0].examGrade}
            </span>
            <span className="text-xs text-[#444651]">
              {mastery[0].subject}
            </span>
          </>
        ) : (
          <>
            <span className="text-2xl font-bold text-[#757682]">-</span>
            <span className="text-xs text-[#757682]">No data</span>
          </>
        )}
      </div>
    </div>
  )
}
