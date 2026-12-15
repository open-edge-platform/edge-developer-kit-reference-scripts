// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { BarChart2 } from "lucide-react"
import type { StudentMasteryResult } from "../../lib/studentStorage"
import { MasteryLadderChart } from "./MasteryLadderChart"

export default function MasterySection({
  mastery,
}: {
  mastery: StudentMasteryResult[]
}) {
  return (
    <section className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-[#c5c5d3] bg-[#f0f4f8] flex items-center gap-2">
        <BarChart2 size={16} className="text-[#00236f]" />
        <div>
          <h3 className="text-sm font-semibold text-[#00236f]">
            Mastery Performance
          </h3>
          <p className="text-xs text-[#444651]">
            Mastery level progress &amp; standard ladder
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#c5c5d3]/40">
        {/* Subject progress */}
        <div className="p-6 space-y-5">
          {mastery.length > 0 ? (
            mastery.map((m) => {
              const pct = Math.round((m.masteredCount / m.totalCount) * 100)
              const levelNum = m.achievedLevelNum
              const barColor =
                levelNum >= 5
                  ? "#00236f"
                  : levelNum === 4
                    ? "#264191"
                    : levelNum === 3
                      ? "#505f76"
                      : "#ba1a1a"
              const badgeBg =
                levelNum >= 4 ? "#dce1ff" : levelNum === 3 ? "#d3e4fe" : "#ffdad6"
              const badgeText =
                levelNum >= 4 ? "#00164e" : levelNum === 3 ? "#0b1c30" : "#93000a"
              return (
                <div key={`${m.studentId}-${m.subject}`}>
                  <div className="flex justify-between items-end mb-1">
                    <span className="text-sm font-semibold">{m.subject}</span>
                    <span
                      className="text-xs font-semibold px-2 py-0.5 rounded"
                      style={{ backgroundColor: badgeBg, color: badgeText }}
                    >
                      {m.achievedLevel} &mdash; {m.masteredCount}/
                      {m.totalCount} standards
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#eaeef2] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: barColor }}
                    />
                  </div>
                  <p className="text-xs text-[#444651] mt-1">
                    {m.nextTarget
                      ? `Next: ${m.nextTarget.description}`
                      : "All learning standards mastered"}
                  </p>
                </div>
              )
            })
          ) : (
            <p className="text-sm text-[#757682]">
              No mastery data - upload a mastery CSV in Data Hub.
            </p>
          )}
        </div>
        {/* Standard Ladder */}
        <div className="p-6">
          <p className="text-xs font-semibold text-[#444651] uppercase tracking-wider mb-3">
            Standard Ladder
          </p>
          <MasteryLadderChart mastery={mastery} />
        </div>
      </div>
    </section>
  )
}
