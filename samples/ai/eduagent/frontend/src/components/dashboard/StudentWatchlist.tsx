// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { useState } from "react"
import { ShieldAlert } from "lucide-react"
import type { RiskArea, StudentInsight } from "./analytics"
import {
  ATTENDANCE_TARGET,
  AT_RISK_LEVEL,
  BEHAVIOR_SUPPORT_AVG,
  CHRONIC_ABSENCE_RATE,
} from "./analytics"
import { DeltaBadge } from "./KpiCard"
import type { StudentRef } from "./types"

const PAGE_SIZE = 8

type Filter = "all" | "High" | RiskArea

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All flagged" },
  { key: "High", label: "High risk" },
  { key: "attendance", label: "Attendance" },
  { key: "mastery", label: "Mastery" },
  { key: "behavior", label: "Behavior" },
]

const areaChip: Record<RiskArea, string> = {
  attendance: "bg-[#fff8ec] text-[#9a3412] border-[#f5d0a9]",
  mastery: "bg-[#fff4f2] text-[#93000a] border-[#ffdad6]",
  behavior: "bg-[#eef1ff] text-[#264191] border-[#dce1ff]",
}

function attendanceClass(rate: number) {
  if (rate < CHRONIC_ABSENCE_RATE) return "text-[#93000a] font-semibold"
  if (rate < ATTENDANCE_TARGET) return "text-[#9a3412] font-semibold"
  return "text-[#171c1f]"
}

export default function StudentWatchlist({
  students,
  hasAnyData,
  onViewAll,
  onOpenStudent,
  onGenerateReport,
}: {
  students: StudentInsight[]
  hasAnyData: boolean
  onViewAll: () => void
  onOpenStudent: (s: StudentRef) => void
  onGenerateReport: (s: StudentRef) => void
}) {
  const [filter, setFilter] = useState<Filter>("all")
  const [expanded, setExpanded] = useState(false)

  const flagged = students.filter((s) => s.riskLevel !== null)
  const counts: Record<Filter, number> = {
    all: flagged.length,
    High: flagged.filter((s) => s.riskLevel === "High").length,
    attendance: flagged.filter((s) => s.reasons.some((r) => r.area === "attendance")).length,
    mastery: flagged.filter((s) => s.reasons.some((r) => r.area === "mastery")).length,
    behavior: flagged.filter((s) => s.reasons.some((r) => r.area === "behavior")).length,
  }
  const rows = flagged.filter((s) =>
    filter === "all"
      ? true
      : filter === "High"
        ? s.riskLevel === "High"
        : s.reasons.some((r) => r.area === filter),
  )
  const visible = expanded ? rows : rows.slice(0, PAGE_SIZE)

  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden">
      <div className="px-5 py-3 border-b border-[#c5c5d3] bg-[#f6fafe] flex flex-wrap gap-3 justify-between items-center">
        <div className="flex items-center gap-2">
          <ShieldAlert size={18} className="text-[#ba1a1a]" />
          <h2 className="text-base font-semibold text-[#171c1f]">
            Students Needing Attention
          </h2>
          <span className="text-xs text-[#757682]">
            combined attendance, mastery &amp; behavior signals
          </span>
        </div>
        <button
          onClick={onViewAll}
          className="text-xs font-semibold text-[#00236f] hover:bg-[#f0f4f8] px-2 py-1 rounded transition-colors"
        >
          View Roster
        </button>
      </div>

      <div className="px-5 py-2 border-b border-[#eaeef2] flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => {
              setFilter(f.key)
              setExpanded(false)
            }}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
              filter === f.key
                ? "bg-[#00236f] text-white"
                : "bg-[#f0f4f8] text-[#444651] hover:bg-[#dfe3e7]"
            }`}
          >
            {f.label} ({counts[f.key]})
          </button>
        ))}
      </div>

      <div className="overflow-x-auto">
        {visible.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#f0f4f8] text-[#444651] text-xs font-semibold uppercase tracking-wider">
                <th className="py-2 px-5">Student</th>
                <th className="py-2 px-3">Risk</th>
                <th className="py-2 px-3 hidden md:table-cell">Attendance</th>
                <th className="py-2 px-3 hidden md:table-cell">Lowest Level</th>
                <th className="py-2 px-3 hidden lg:table-cell">Behavior</th>
                <th className="py-2 px-3">Why flagged</th>
                <th className="py-2 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {visible.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-[#eaeef2] last:border-b-0 hover:bg-[#f6fafe] transition-colors align-top"
                >
                  <td className="py-3 px-5 font-medium">
                    <button
                      onClick={() => onOpenStudent({ id: s.id, name: s.name })}
                      className="hover:underline text-left text-[#00236f]"
                    >
                      {s.name}
                    </button>
                    <div className="text-[11px] text-[#757682]">{s.id}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                        s.riskLevel === "High"
                          ? "bg-[#ffdad6] text-[#93000a]"
                          : "bg-[#ffedd5] text-[#9a3412]"
                      }`}
                    >
                      {s.riskLevel}
                    </span>
                  </td>
                  <td className="py-3 px-3 hidden md:table-cell">
                    {s.attendanceRate !== null ? (
                      <span className={attendanceClass(s.attendanceRate)}>
                        {s.attendanceRate}%
                        <span className="text-[11px] font-normal text-[#757682]">
                          {" "}
                          ({s.attendanceDays}d)
                        </span>
                      </span>
                    ) : (
                      <span className="text-[#757682]">—</span>
                    )}
                  </td>
                  <td className="py-3 px-3 hidden md:table-cell">
                    {s.lowestLevelLabel ? (
                      <span
                        className={
                          (s.lowestLevel ?? 0) <= AT_RISK_LEVEL
                            ? "text-[#93000a] font-semibold"
                            : "text-[#171c1f]"
                        }
                      >
                        {s.lowestLevelLabel}
                        {s.lowestLevelSubject && (
                          <span className="text-[11px] font-normal text-[#757682]">
                            {" "}
                            {s.lowestLevelSubject}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-[#757682]">—</span>
                    )}
                  </td>
                  <td className="py-3 px-3 hidden lg:table-cell">
                    {s.behaviorAvg !== null ? (
                      <span className="flex items-center gap-1.5">
                        <span
                          className={
                            s.behaviorAvg < BEHAVIOR_SUPPORT_AVG
                              ? "text-[#93000a] font-semibold"
                              : "text-[#171c1f]"
                          }
                        >
                          {s.behaviorAvg}/4
                        </span>
                        <DeltaBadge value={s.behaviorChange} />
                      </span>
                    ) : (
                      <span className="text-[#757682]">—</span>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap gap-1">
                      {s.reasons.map((r, i) => (
                        <span
                          key={i}
                          className={`px-1.5 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${areaChip[r.area]}`}
                        >
                          {r.label}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3 px-5 text-right whitespace-nowrap">
                    <button
                      onClick={() => onGenerateReport({ id: s.id, name: s.name })}
                      className="bg-[#00236f] text-white px-2 py-1 rounded text-xs font-semibold hover:opacity-90 transition-opacity"
                    >
                      Generate Report
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-10 text-center text-[#757682] text-sm">
            {!hasAnyData
              ? "Upload attendance, mastery, or behavior data to start monitoring students."
              : flagged.length === 0
                ? "No students are flagged right now - attendance, mastery and behavior are all on track."
                : "No students match this filter."}
          </div>
        )}
      </div>

      {rows.length > PAGE_SIZE && (
        <div className="px-5 py-2 border-t border-[#eaeef2] text-center">
          <button
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-semibold text-[#00236f] hover:underline"
          >
            {expanded ? "Show less" : `Show all ${rows.length} students`}
          </button>
        </div>
      )}
    </div>
  )
}
