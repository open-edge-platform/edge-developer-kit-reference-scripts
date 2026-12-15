// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Brain } from "lucide-react"
import { BehavioralWeeklyChart } from "./BehavioralWeeklyChart"
import { ratingLabel } from "./helpers"
import type { BehavioralRatings, WeeklyBehavioralEntry } from "./types"

export default function BehavioralSection({
  behavioral,
  weeklyBehavioral,
}: {
  behavioral: BehavioralRatings | null
  weeklyBehavioral: WeeklyBehavioralEntry[]
}) {
  return (
    <section className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-[#c5c5d3] bg-[#f0f4f8] flex items-center gap-2">
        <Brain size={16} className="text-[#00236f]" />
        <div>
          <h3 className="text-sm font-semibold text-[#00236f]">Behavioral</h3>
          <p className="text-xs text-[#444651]">
            Category averages &amp; weekly trend
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#c5c5d3]/40">
        {/* Category bars */}
        <div className="p-6 space-y-3">
          {behavioral ? (
            (
              [
                "participation",
                "collaboration",
                "discipline",
                "responsibility",
              ] as const
            ).map((cat) => {
              const v = behavioral[cat]
              return (
                <div key={cat}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium capitalize">{cat}</span>
                    <span className="font-semibold text-[#444651]">
                      {ratingLabel(v)}
                    </span>
                  </div>
                  <div className="w-full bg-[#eaeef2] rounded-full h-2">
                    <div
                      className={`h-2 rounded-full ${v >= 3 ? "bg-[#00236f]" : v >= 2 ? "bg-[#90a8ff]" : "bg-[#f39461]"}`}
                      style={{ width: `${(v / 4) * 100}%` }}
                    />
                  </div>
                </div>
              )
            })
          ) : (
            <p className="text-sm text-[#757682]">
              No behavioral ratings recorded yet.
            </p>
          )}
        </div>
        {/* Weekly trend */}
        <div className="p-6 flex flex-col justify-center">
          <p className="text-xs font-semibold text-[#444651] uppercase tracking-wider mb-3">
            Weekly Trend
          </p>
          <BehavioralWeeklyChart data={weeklyBehavioral} />
        </div>
      </div>
    </section>
  )
}
