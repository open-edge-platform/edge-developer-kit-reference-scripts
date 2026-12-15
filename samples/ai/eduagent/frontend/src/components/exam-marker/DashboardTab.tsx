// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import {
  CheckCircle2,
  Users,
  TrendingUp,
  BookOpen,
} from "lucide-react"
import type { SavedRecord } from "../../lib/ai-exam-marking/types"
import { getRecordTotal, parseScore } from "./utils"

interface DashboardTabProps {
  records: SavedRecord[]
}

export function DashboardTab({ records }: DashboardTabProps) {
  const scored = records
    .map((r) => {
      const total = getRecordTotal(r)
      if (!total) return null
      const pct = Math.round((total[0] / total[1]) * 100)
      return { record: r, pct }
    })
    .filter(Boolean) as { record: SavedRecord; pct: number }[]

  const avgPct =
    scored.length > 0
      ? Math.round(scored.reduce((s, r) => s + r.pct, 0) / scored.length)
      : null
  const passRate =
    scored.length > 0
      ? Math.round(
          (scored.filter((r) => r.pct >= 50).length / scored.length) * 100,
        )
      : null

  const BUCKETS = [
    { label: "0–20%", min: 0, max: 20 },
    { label: "21–40%", min: 21, max: 40 },
    { label: "41–60%", min: 41, max: 60 },
    { label: "61–80%", min: 61, max: 80 },
    { label: "81–100%", min: 81, max: 100 },
  ]
  const buckets = BUCKETS.map((b) => ({
    ...b,
    count: scored.filter((r) => r.pct >= b.min && r.pct <= b.max).length,
  }))
  const maxBucketCount = Math.max(...buckets.map((b) => b.count), 1)

  const questionStats = (() => {
    const map: Record<
      string,
      { totalAwarded: number; totalMax: number; count: number }
    > = {}
    for (const record of records) {
      for (const entry of record.llmResult.response) {
        const score = parseScore(entry.marksAwardedOverMaxMarks)
        if (!score) continue
        const key = `Q${entry.questionNumber}`
        if (!map[key]) map[key] = { totalAwarded: 0, totalMax: 0, count: 0 }
        map[key].totalAwarded += score[0]
        map[key].totalMax += score[1]
        map[key].count += 1
      }
    }
    return Object.entries(map)
      .map(([label, d]) => ({
        label,
        avgPct:
          d.totalMax > 0 ? Math.round((d.totalAwarded / d.totalMax) * 100) : 0,
        avgAwarded: d.count > 0 ? +(d.totalAwarded / d.count).toFixed(1) : 0,
        avgMax: d.count > 0 ? +(d.totalMax / d.count).toFixed(1) : 0,
      }))
      .sort(
        (a, b) =>
          parseInt(a.label.replace("Q", "")) -
          parseInt(b.label.replace("Q", "")),
      )
  })()

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-bold text-[#171c1f] text-lg">Class Dashboard</h3>
          <p className="text-xs text-[#64748b] mt-0.5">
            Overview of all graded exam results
          </p>
        </div>
        {records.length > 0 && (
          <span className="text-xs text-[#64748b] bg-[#f5f5fa] px-3 py-1.5 rounded-full border border-[#eaeef2]">
            {new Date().toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
          </span>
        )}
      </div>

      {records.length === 0 ? (
        <div className="bg-white/80 rounded-2xl p-16 text-center border border-[#eaeef2]">
          <div className="w-16 h-16 rounded-full bg-[#f5f5fa] flex items-center justify-center mx-auto mb-4">
            <BookOpen size={28} className="text-[#94a3b8]" />
          </div>
          <p className="text-sm font-medium text-[#444651]">No graded exams yet</p>
          <p className="text-xs text-[#94a3b8] mt-1">
            Grade some answer sheets to see analytics here.
          </p>
        </div>
      ) : (
        <>
          {/* KPI row */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="bg-white/80 rounded-2xl p-5 shadow-sm border border-[#eaeef2] flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#64748b]">Total Students</span>
                <div className="w-8 h-8 rounded-lg bg-[#4f5bd5]/10 flex items-center justify-center">
                  <Users size={15} className="text-[#4f5bd5]" />
                </div>
              </div>
              <p className="text-3xl font-bold text-[#171c1f] leading-none">{records.length}</p>
              <p className="text-[10px] text-[#94a3b8]">
                {scored.length} scored · {records.length - scored.length} pending
              </p>
            </div>

            <div className="bg-white/80 rounded-2xl p-5 shadow-sm border border-[#eaeef2] flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#64748b]">Class Average</span>
                <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center">
                  <TrendingUp size={15} className="text-blue-500" />
                </div>
              </div>
              <p className="text-3xl font-bold text-[#171c1f] leading-none">
                {avgPct !== null ? `${avgPct}%` : "—"}
              </p>
              <div className="h-1.5 rounded-full bg-[#eaeef2] overflow-hidden">
                <div
                  className="h-full rounded-full bg-blue-400"
                  style={{ width: `${avgPct ?? 0}%` }}
                />
              </div>
            </div>

            <div className="bg-white/80 rounded-2xl p-5 shadow-sm border border-[#eaeef2] flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#64748b]">Pass Rate ≥50%</span>
                <div className="w-8 h-8 rounded-lg bg-green-50 flex items-center justify-center">
                  <CheckCircle2 size={15} className="text-green-500" />
                </div>
              </div>
              <p className="text-3xl font-bold text-[#171c1f] leading-none">
                {passRate !== null ? `${passRate}%` : "—"}
              </p>
              <p className="text-[10px] text-[#94a3b8]">
                {scored.filter((r) => r.pct >= 50).length} passed ·{" "}
                {scored.filter((r) => r.pct < 50).length} failed
              </p>
            </div>
          </div>

          {/* Score Distribution + Per-Question side by side on wide screens */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Score Distribution */}
            <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h4 className="text-sm font-semibold text-[#171c1f]">Score Distribution</h4>
                  <p className="text-[10px] text-[#94a3b8] mt-0.5">Students per score band</p>
                </div>
                <span className="text-xs text-[#64748b] font-medium bg-[#f5f5fa] px-2 py-1 rounded-lg">
                  {scored.length} graded
                </span>
              </div>
              <div className="space-y-3">
                {buckets.map((b, i) => {
                  const pctOfClass =
                    scored.length > 0
                      ? Math.round((b.count / scored.length) * 100)
                      : 0
                  const colors = [
                    "bg-red-400",
                    "bg-orange-400",
                    "bg-amber-400",
                    "bg-blue-400",
                    "bg-green-400",
                  ]
                  return (
                    <div key={b.label} className="flex items-center gap-3">
                      <span className="text-[11px] text-[#64748b] w-16 shrink-0">
                        {b.label}
                      </span>
                      <div className="flex-1 h-6 bg-[#f5f5fa] rounded-lg overflow-hidden">
                        <div
                          className={`h-full rounded-lg flex items-center justify-end pr-2 transition-all duration-500 ${colors[i]}`}
                          style={{
                            width:
                              maxBucketCount > 0
                                ? `${Math.max(
                                    (b.count / maxBucketCount) * 100,
                                    b.count > 0 ? 8 : 0,
                                  )}%`
                                : "0%",
                          }}
                        >
                          {b.count > 0 && (
                            <span className="text-[10px] font-semibold text-white">
                              {b.count}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="text-[11px] text-[#94a3b8] w-8 text-right shrink-0">
                        {pctOfClass > 0 ? `${pctOfClass}%` : "—"}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Per-Question Averages */}
            {questionStats.length > 0 ? (
              <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h4 className="text-sm font-semibold text-[#171c1f]">
                      Per-Question Averages
                    </h4>
                    <p className="text-[10px] text-[#94a3b8] mt-0.5">
                      Average marks awarded per question
                    </p>
                  </div>
                </div>
                <div className="space-y-3">
                  {questionStats.map((q) => (
                    <div key={q.label} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#4f5bd5]">
                          {q.label}
                        </span>
                        <span className="text-[11px] text-[#64748b]">
                          {q.avgAwarded}/{q.avgMax}
                          <span
                            className={`ml-1.5 font-semibold ${q.avgPct >= 50 ? "text-green-600" : "text-red-500"}`}
                          >
                            {q.avgPct}%
                          </span>
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#f5f5fa] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            q.avgPct >= 75
                              ? "bg-green-400"
                              : q.avgPct >= 50
                                ? "bg-blue-400"
                                : q.avgPct >= 25
                                  ? "bg-amber-400"
                                  : "bg-red-400"
                          }`}
                          style={{ width: `${q.avgPct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2] flex items-center justify-center">
                <p className="text-xs text-[#94a3b8]">No per-question data yet</p>
              </div>
            )}
          </div>

          {/* Student Results Table */}
          <div className="bg-white/80 rounded-2xl shadow-sm border border-[#eaeef2] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#eaeef2]">
              <div>
                <h4 className="text-sm font-semibold text-[#171c1f]">Student Results</h4>
                <p className="text-[10px] text-[#94a3b8] mt-0.5">
                  Individual scores and pass/fail outcomes
                </p>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-[#64748b]">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-green-400 inline-block" /> Pass
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-red-400 inline-block" /> Fail
                </span>
              </div>
            </div>
            <div className="grid grid-cols-[1fr_auto_auto_72px_56px] gap-x-4 px-6 py-2 bg-[#f5f5fa] border-b border-[#eaeef2]">
              <span className="text-[10px] font-semibold text-[#94a3b8] uppercase tracking-wide">
                Student
              </span>
              <span className="text-[10px] font-semibold text-[#94a3b8] uppercase tracking-wide">
                Score
              </span>
              <span className="text-[10px] font-semibold text-[#94a3b8] uppercase tracking-wide">
                Progress
              </span>
              <span className="text-[10px] font-semibold text-[#94a3b8] uppercase tracking-wide text-right">
                Pct
              </span>
              <span className="text-[10px] font-semibold text-[#94a3b8] uppercase tracking-wide text-right">
                Status
              </span>
            </div>
            <div className="divide-y divide-[#f5f5fa]">
              {scored
                .slice()
                .sort((a, b) => b.pct - a.pct)
                .map(({ record, pct }, idx) => {
                  const total = getRecordTotal(record)
                  return (
                    <div
                      key={record.id}
                      className="grid grid-cols-[1fr_auto_auto_72px_56px] gap-x-4 px-6 py-3 items-center hover:bg-[#f9f9fc] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-[#4f5bd5]/10 flex items-center justify-center shrink-0">
                          <span className="text-[10px] font-bold text-[#4f5bd5]">
                            {idx + 1}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#171c1f] truncate">
                            {record.studentName || "Unknown"}
                          </p>
                          <p className="text-[10px] text-[#94a3b8] truncate">
                            {record.studentId
                              ? `ID: ${record.studentId}`
                              : new Date(record.timestamp).toLocaleDateString()}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#171c1f] tabular-nums whitespace-nowrap">
                        {total ? `${total[0]}/${total[1]}` : "—"}
                      </span>
                      <div className="w-20 h-2 rounded-full bg-[#eaeef2] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${pct >= 50 ? "bg-green-400" : "bg-red-400"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-right tabular-nums text-[#444651]">
                        {pct}%
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full text-right w-fit ml-auto ${
                          pct >= 50
                            ? "bg-green-100 text-green-700"
                            : "bg-red-100 text-red-600"
                        }`}
                      >
                        {pct >= 50 ? "Pass" : "Fail"}
                      </span>
                    </div>
                  )
                })}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
