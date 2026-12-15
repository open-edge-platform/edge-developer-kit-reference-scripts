// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { StudentMasteryResult } from "../../lib/studentStorage"

export const MasteryLadderChart: React.FC<{
  mastery: StudentMasteryResult[]
}> = ({ mastery }) => {
  if (mastery.length === 0)
    return (
      <p className="text-sm text-[#757682] text-center py-8">
        No mastery data uploaded yet.
      </p>
    )

  const statusStyle = (s: string) =>
    s === "Mastered"
      ? {
          fill: "#00236f",
          badge: "bg-[#d3e4fe] text-[#0b1c30]",
          label: "\u2713",
        }
      : s === "Next Target"
        ? {
            fill: "#f39461",
            badge: "bg-[#ffdbcb] text-[#341100]",
            label: "Next",
          }
        : {
            fill: "#dfe3e7",
            badge: "bg-[#eaeef2] text-[#757682]",
            label: "-",
          }

  return (
    <div className="space-y-4">
      {mastery.map((m) => (
        <div key={`${m.studentId}-${m.subject}`}>
          <p className="text-xs font-semibold text-[#444651] mb-2">
            {m.subject}{" "}
            <span className="text-[#00236f]">            {m.achievedLevel}</span>
          </p>
          <div className="space-y-1.5">
                        {m.standardItems.map((item) => {
                          const st = statusStyle(item.masteryStatus)
              const pct =
                            item.masteryStatus === "Mastered"
                  ? "100%"
                              : item.masteryStatus === "Next Target"
                    ? "45%"
                    : "0%"
              return (
                            <div key={item.standardCode} className="flex items-center gap-2">
                  <span className="text-[10px] text-[#757682] w-12 shrink-0 truncate">
                                {item.standardCode}
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-[#eaeef2] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: pct, backgroundColor: st.fill }}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 min-w-[38px] text-center ${st.badge}`}
                  >
                    {st.label}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
