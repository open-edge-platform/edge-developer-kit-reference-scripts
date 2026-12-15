// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { StudentMasteryResult } from "../../lib/studentStorage"

export default function LearningStandardDetail({
  mastery,
}: {
  mastery: StudentMasteryResult[]
}) {
  if (mastery.length === 0) return null

  return (
    <div>
      <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-3 border-b border-[#dfe3e7] pb-2">
        Learning Standard Detail
      </h4>
      {mastery.map((m) => (
        <div
          key={`${m.studentId}-${m.subject}-detail`}
          className="overflow-x-auto border border-[#c5c5d3] rounded-lg mb-4"
        >
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f0f4f8]">
              <tr>
                {["Standard Code", "Description", "Status"].map((col) => (
                  <th
                    key={col}
                    className="p-2 px-3 border-b border-[#c5c5d3] text-[#444651] font-semibold uppercase tracking-wider"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#c5c5d3]/50">
              {m.standardItems.map((item) => {
                const badgeCls =
                  item.masteryStatus === "Mastered"
                    ? "bg-[#d3e4fe] text-[#0b1c30]"
                    : item.masteryStatus === "Next Target"
                      ? "bg-[#ffdbcb] text-[#341100]"
                      : "bg-[#eaeef2] text-[#444651]"
                return (
                  <tr key={item.standardCode} className="hover:bg-[#f6fafe]">
                    <td className="p-2 px-3 font-mono text-[#505f76]">
                      {item.standardCode}
                    </td>
                    <td className="p-2 px-3 text-[#171c1f]">
                      {item.description}
                    </td>
                    <td className="p-2 px-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${badgeCls}`}
                      >
                        {item.masteryStatus}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}
