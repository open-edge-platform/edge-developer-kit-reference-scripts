// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Search } from "lucide-react"
import type { StudentMasteryResult } from "../../lib/studentStorage"
import StudentRow from "./StudentRow"

export default function MasteryTable({
  filtered,
  totalResultsCount,
  subjects,
  subjectFilter,
  onSubjectFilterChange,
  availableTerms,
  termFilter,
  onTermFilterChange,
  searchQuery,
  onSearchChange,
}: {
  filtered: StudentMasteryResult[]
  totalResultsCount: number
  subjects: string[]
  subjectFilter: string
  onSubjectFilterChange: (s: string) => void
  availableTerms: string[]
  termFilter: string
  onTermFilterChange: (t: string) => void
  searchQuery: string
  onSearchChange: (q: string) => void
}) {
  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden flex flex-col">
      {/* Toolbar */}
      <div className="p-4 border-b border-[#c5c5d3] bg-[#f6fafe] flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-semibold text-[#171c1f]">
            Student Mastery Mapping
          </span>
          {subjects.length > 2 &&
            subjects.map((s) => (
              <button
                key={s}
                onClick={() => onSubjectFilterChange(s)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  subjectFilter === s
                    ? "bg-[#00236f] text-white border-[#00236f]"
                    : "bg-white text-[#444651] border-[#c5c5d3] hover:bg-[#dfe3e7]"
                }`}
              >
                {s}
              </button>
            ))}
          {/* Term filter */}
          {availableTerms.length > 1 && (
            <div className="flex items-center gap-1 border-l border-[#c5c5d3] pl-2">
              {availableTerms.map((t) => (
                <button
                  key={t}
                  onClick={() => onTermFilterChange(t)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    termFilter === t
                      ? "bg-[#505f76] text-white border-[#505f76]"
                      : "bg-white text-[#444651] border-[#c5c5d3] hover:bg-[#dfe3e7]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative">
          <Search
            size={16}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#757682]"
          />
          <input
            className="pl-8 pr-3 py-1.5 bg-[#eaeef2] rounded-md border border-[#c5c5d3] focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] text-sm text-[#171c1f] w-48 outline-none transition-all"
            placeholder="Find student..."
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[820px]">
          <thead>
            <tr className="bg-[#f0f4f8] border-b border-[#c5c5d3]">
              {[
                "Student",
                "Subject",
                "Exam Grade",
                "Overall Level",
                "Mastered Standards",
                "Next Target",
                "",
              ].map((col) => (
                <th
                  key={col}
                  className="p-3 px-4 text-xs font-semibold tracking-widest uppercase text-[#505f76]"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-sm divide-y divide-[#c5c5d3]/50">
            {filtered.length > 0 ? (
              filtered.map((r) => (
                <StudentRow key={`${r.studentId}-${r.subject}`} result={r} />
              ))
            ) : (
              <tr>
                <td colSpan={7} className="p-10 text-center text-[#444651]">
                  {totalResultsCount === 0
                    ? "No mastery data yet. Switch to the Data Entry tab to record student results."
                    : "No students match your search."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > 0 && (
        <div className="p-3 px-4 border-t border-[#c5c5d3] bg-[#f0f4f8] text-xs text-[#505f76]">
          {filtered.length} student{filtered.length !== 1 ? "s" : ""} · Click a
          row to expand standard-level breakdown
        </div>
      )}
    </div>
  )
}
