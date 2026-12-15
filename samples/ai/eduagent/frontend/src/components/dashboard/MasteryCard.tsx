// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { ArrowRight, BarChart3 } from "lucide-react"
import type { SubjectSummary } from "./analytics"

const LEVEL_COLORS = [
  "#ba1a1a",
  "#f39461",
  "#f5c26b",
  "#90a8ff",
  "#4059aa",
  "#00236f",
]

export default function MasteryCard({
  distribution,
  bySubject,
  onViewMastery,
}: {
  distribution: number[]
  bySubject: SubjectSummary[]
  onViewMastery: () => void
}) {
  const total = distribution.reduce((a, b) => a + b, 0)
  const max = Math.max(...distribution, 1)

  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-5 flex flex-col">
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-2">
          <BarChart3 size={18} className="text-[#00236f]" />
          <h2 className="text-base font-semibold text-[#171c1f]">
            Mastery
          </h2>
          <span className="text-xs text-[#757682]">latest term</span>
        </div>
        <button
          onClick={onViewMastery}
          className="text-xs font-semibold text-[#00236f] hover:bg-[#f0f4f8] px-2 py-1 rounded flex items-center gap-1 transition-colors"
        >
          Details <ArrowRight size={14} />
        </button>
      </div>
      {total === 0 ? (
        <div className="flex-1 min-h-[160px] flex items-center justify-center text-center text-sm text-[#757682]">
          Enter or upload mastery assessments to see the level distribution.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <h3 className="text-xs font-semibold text-[#444651] uppercase tracking-wider mb-3">
              Level Distribution
            </h3>
            <div className="flex items-end gap-2 h-[140px]">
              {distribution.map((count, i) => (
                <div
                  key={i}
                  className="flex-1 flex flex-col items-center justify-end h-full"
                  title={`L${i + 1}: ${count} (${Math.round((count / total) * 100)}%)`}
                >
                  <span className="text-[11px] font-semibold text-[#171c1f] mb-1">
                    {count}
                  </span>
                  <div
                    className="w-full rounded-t-sm"
                    style={{
                      height: `${(count / max) * 85}%`,
                      minHeight: count > 0 ? 4 : 0,
                      background: LEVEL_COLORS[i],
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-2 mt-1 border-t border-[#c5c5d3] pt-1">
              {distribution.map((_, i) => (
                <span
                  key={i}
                  className="flex-1 text-center text-[11px] text-[#444651] font-medium"
                >
                  L{i + 1}
                </span>
              ))}
            </div>
          </div>
          <div>
            <h3 className="text-xs font-semibold text-[#444651] uppercase tracking-wider mb-3">
              By Subject (% at L4+)
            </h3>
            <div className="flex flex-col gap-3 max-h-[170px] overflow-y-auto pr-1">
              {bySubject.map((s) => (
                <div key={s.subject}>
                  <div className="flex justify-between items-center text-sm mb-1 gap-2">
                    <span className="truncate text-[#171c1f]">{s.subject}</span>
                    <span className="shrink-0 text-xs text-[#444651]">
                      avg L{s.avgLevel} ·{" "}
                      <span className="font-semibold text-[#171c1f]">
                        {s.proficientPct}%
                      </span>
                      {s.atRiskCount > 0 && (
                        <span className="ml-1 text-[#93000a] font-semibold">
                          · {s.atRiskCount} at risk
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="w-full bg-[#eaeef2] rounded-full h-2">
                    <div
                      className="h-2 rounded-full bg-[#00236f]"
                      style={{ width: `${s.proficientPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
