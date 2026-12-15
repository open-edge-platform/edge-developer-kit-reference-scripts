// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { useState } from "react"
import type { FC } from "react"
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react"
import type { StudentMasteryResult } from "../../lib/studentStorage"
import MasteryBadge from "./MasteryBadge"
import { levelColor } from "./helpers"

const StudentRow: FC<{ result: StudentMasteryResult }> = ({ result }) => {
  const [expanded, setExpanded] = useState(false)
  const initials = result.fullName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()
  const isAtRisk = result.achievedLevelNum <= 2

  return (
    <>
      <tr
        className={`hover:bg-[#d0e1fb]/20 transition-colors cursor-pointer ${isAtRisk ? "bg-[#ffdad6]/10" : ""}`}
        onClick={() => setExpanded((v) => !v)}
      >
        <td className="p-3 px-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#dfe3e7] flex items-center justify-center text-sm font-semibold text-[#00236f] shrink-0">
              {initials}
            </div>
            <div>
              <p className="font-medium text-[#171c1f] flex items-center gap-1.5">
                {result.fullName}
                {isAtRisk && (
                  <AlertTriangle
                    size={13}
                    className="text-[#ba1a1a] shrink-0"
                  />
                )}
              </p>
              <p className="text-xs text-[#757682]">{result.studentId}</p>
            </div>
          </div>
        </td>
        <td className="p-3 px-4 text-sm text-[#444651]">{result.subject}</td>
        <td className="p-3 px-4">
          <span className="inline-flex items-center justify-center font-semibold text-sm px-2 py-0.5 rounded border border-[#c5c5d3] bg-[#f6fafe]">
            {result.examGrade}
          </span>
        </td>
        <td className="p-3 px-4">
          <span
            className={`inline-flex items-center justify-center w-12 h-7 rounded font-semibold text-sm             ${levelColor(result.achievedLevelNum)}`}
          >
                        {result.achievedLevel}
          </span>
        </td>
        <td className="p-3 px-4">
          <div className="flex items-center gap-2">
            <div className="w-24 bg-[#e4e9ed] rounded-full h-1.5">
              <div
                className="bg-[#00236f] h-1.5 rounded-full"
                style={{
                  width: `${(result.masteredCount / result.totalCount) * 100}%`,
                }}
              />
            </div>
            <span className="text-xs text-[#444651] font-semibold shrink-0">
              {result.masteredCount}/{result.totalCount}
            </span>
          </div>
        </td>
        <td className="p-3 px-4 max-w-[200px]">
          {result.nextTarget ? (
            <span className="text-xs text-[#341100] bg-[#ffdbcb] px-2 py-0.5 rounded font-medium truncate block">
              {result.nextTarget.description}
            </span>
          ) : (
            <span className="text-xs text-[#166534] bg-[#dcfce7] px-2 py-0.5 rounded font-medium">
              All Mastered
            </span>
          )}
        </td>
        <td className="p-3 px-4 text-right">
          {expanded ? (
            <ChevronDown size={16} className="text-[#757682] inline" />
          ) : (
            <ChevronRight size={16} className="text-[#757682] inline" />
          )}
        </td>
      </tr>

      {/* Expanded standard breakdown */}
      {expanded && (
        <tr>
          <td
            colSpan={7}
            className="bg-[#f6fafe] border-b border-[#c5c5d3]/50 px-4 pb-3 pt-0"
          >
            <table className="w-full text-xs border-collapse mt-1">
              <thead>
                <tr className="text-[#444651] uppercase tracking-wider">
                  <th className="text-left py-1.5 pr-4 font-semibold w-20">
                    Standard Code
                  </th>
                  <th className="text-left py-1.5 pr-4 font-semibold">
                    Description
                  </th>
                  <th className="text-center py-1.5 pr-4 font-semibold w-20">
                    Req. Level
                  </th>
                  <th className="text-left py-1.5 font-semibold w-40">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#c5c5d3]/30">
                {result.standardItems.map((item) => (
                  <tr key={item.standardCode} className="text-[#171c1f]">
                    <td className="py-1.5 pr-4 font-mono text-[#505f76]">
                      {item.standardCode}
                    </td>
                    <td className="py-1.5 pr-4">{item.description}</td>
                    <td className="py-1.5 pr-4 text-center">
                      <span
                        className={`inline-flex items-center justify-center w-10 h-5 rounded text-[10px] font-semibold ${levelColor(parseInt(item.requiredLevel.replace(/\D/g, "")))}`}
                      >
                        {item.requiredLevel}
                      </span>
                    </td>
                    <td className="py-1.5">
                      <MasteryBadge status={item.masteryStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  )
}

export default StudentRow
