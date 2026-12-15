// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { WeeklyBehavioralEntry } from "./types"

const CHART_HEIGHT = 160

const BCAT_COLORS: Record<string, string> = {
  participation: "#00236f",
  collaboration: "#4059aa",
  discipline: "#505f76",
  responsibility: "#90a8ff",
}

const CATS = [
  "participation",
  "collaboration",
  "discipline",
  "responsibility",
] as const

// Ratings run 1-4; x is the centre of each week's label slot.
const yPct = (v: number) => 100 - ((v - 1) / 3) * 100
const xPct = (i: number, n: number) => ((i + 0.5) / n) * 100

export const BehavioralWeeklyChart: React.FC<{
  data: WeeklyBehavioralEntry[]
}> = ({ data }) => {
  if (data.length === 0)
    return (
      <p className="text-sm text-[#757682] text-center py-8">
        No weekly behavioral data yet.
      </p>
    )

  return (
    <div>
      <div className="relative pl-6" style={{ height: CHART_HEIGHT }}>
        {[4, 3, 2, 1].map((v) => (
          <div
            key={v}
            className="absolute left-0 right-0 flex items-center"
            style={{
              bottom: `${((v - 1) / 3) * 100}%`,
              transform: "translateY(50%)",
            }}
          >
            <span className="w-5 text-[10px] text-[#757682] text-right pr-1">
              {v}
            </span>
            <div className="flex-1 h-px bg-[#eaeef2]" />
          </div>
        ))}
        <div className="relative h-full z-10">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
            aria-label="Behavioral weekly trend chart"
          >
            {data.length > 1 &&
              CATS.map((cat) => (
                <polyline
                  key={cat}
                  points={data
                    .map((d, i) => `${xPct(i, data.length)},${yPct(d[cat])}`)
                    .join(" ")}
                  fill="none"
                  stroke={BCAT_COLORS[cat]}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              ))}
          </svg>
          {CATS.map((cat) =>
            data.map((d, i) => (
              <span
                key={`${cat}-${d.weekKey}`}
                className="absolute w-2 h-2 rounded-full -translate-x-1/2 translate-y-1/2 ring-1 ring-white"
                style={{
                  left: `${xPct(i, data.length)}%`,
                  bottom: `${100 - yPct(d[cat])}%`,
                  backgroundColor: BCAT_COLORS[cat],
                }}
                title={`${d.weekLabel} · ${cat}: ${d[cat]}/4`}
              />
            )),
          )}
        </div>
      </div>
      <div className="pl-6 flex mt-1">
        {data.map((d) => (
          <span
            key={d.weekKey}
            className="flex-1 text-center text-[10px] text-[#757682] whitespace-nowrap"
          >
            {d.weekLabel}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 mt-3 text-[11px] text-[#444651]">
        {CATS.map((cat) => (
          <span key={cat} className="flex items-center gap-1">
            <span
              className="w-2.5 h-2.5 rounded-sm"
              style={{ backgroundColor: BCAT_COLORS[cat] }}
            />
            <span className="capitalize">{cat}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
