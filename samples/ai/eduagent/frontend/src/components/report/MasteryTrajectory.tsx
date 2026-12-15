// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { StudentMasteryResult } from "../../lib/studentStorage"

export default function MasteryTrajectory({
  mastery,
}: {
  mastery: StudentMasteryResult[]
}) {
  if (mastery.length === 0)
    return (
      <div className="rounded-lg border border-dashed border-[#c5c5d3] p-4 text-sm text-[#757682] text-center">
        No mastery data - upload a mastery CSV in the Data Hub.
      </div>
    )

  return (
    <div>
      <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-3 border-b border-[#dfe3e7] pb-2">
        Mastery Trajectory
      </h4>
      <div className="space-y-4">
        {mastery.map((m) => {
          const pct = Math.round((m.masteredCount / m.totalCount) * 100)
          return (
            <div key={`${m.studentId}-${m.subject}`}>
              <div className="flex justify-between text-sm mb-1">
                <span className="font-semibold text-[#171c1f]">
                  {m.subject}
                </span>
                <span className="text-[#264191]">
                  {m.achievedLevel} - {m.masteredCount}/{m.totalCount} standards
                </span>
              </div>
              <div className="h-2 w-full bg-[#dfe3e7] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#00236f] rounded-full transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-xs text-[#444651] mt-1">
                {m.nextTarget
                  ? `Next target: ${m.nextTarget.description}`
                  : "All learning standards mastered"}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
