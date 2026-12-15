// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { ArrowRight, Smile } from "lucide-react"
import { formatWeekLabel } from "../behavioral/helpers"
import type { BehaviorCategorySummary } from "./analytics"
import { DeltaBadge } from "./KpiCard"

function barColor(avg: number) {
  if (avg >= 3) return "bg-[#00236f]"
  if (avg >= 2) return "bg-[#90a8ff]"
  return "bg-[#f39461]"
}

export default function BehaviorCard({
  categories,
  latestWeek,
  ratedCount,
  onViewBehavior,
}: {
  categories: BehaviorCategorySummary[]
  latestWeek: string | null
  ratedCount: number
  onViewBehavior: () => void
}) {
  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-5 flex flex-col">
      <div className="flex justify-between items-center mb-1">
        <div className="flex items-center gap-2">
          <Smile size={18} className="text-[#00236f]" />
          <h2 className="text-base font-semibold text-[#171c1f]">
            Behavior Snapshot
          </h2>
        </div>
        <button
          onClick={onViewBehavior}
          className="text-xs font-semibold text-[#00236f] hover:bg-[#f0f4f8] px-2 py-1 rounded flex items-center gap-1 transition-colors"
        >
          Details <ArrowRight size={14} />
        </button>
      </div>
      {latestWeek && categories.length > 0 ? (
        <>
          <p className="text-xs text-[#757682] mb-4">
            {formatWeekLabel(latestWeek)} · {ratedCount} rated · vs previous
            week
          </p>
          <div className="flex flex-col gap-4">
            {categories.map((c) => (
              <div key={c.key}>
                <div className="flex justify-between items-center text-sm mb-1">
                  <span className="text-[#171c1f]">{c.label}</span>
                  <span className="flex items-center gap-2">
                    {c.prevAvg !== null && (
                      <DeltaBadge
                        value={Math.round((c.avg - c.prevAvg) * 10) / 10}
                      />
                    )}
                    <span className="font-semibold w-10 text-right">
                      {c.avg}/4
                    </span>
                  </span>
                </div>
                <div className="w-full bg-[#eaeef2] rounded-full h-2">
                  <div
                    className={`h-2 rounded-full ${barColor(c.avg)}`}
                    style={{ width: `${(c.avg / 4) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="flex-1 min-h-[160px] flex items-center justify-center text-center text-sm text-[#757682]">
          Rate students in Behavioral Entry to see class behavior trends.
        </div>
      )}
    </div>
  )
}
