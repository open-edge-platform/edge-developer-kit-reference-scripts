// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Info,
  Lightbulb,
  TrendingUp,
} from "lucide-react"
import type { Insight } from "./analytics"
import type { View } from "./types"

const toneStyles: Record<
  Insight["tone"],
  { icon: typeof Info; iconClass: string; bg: string }
> = {
  alert: { icon: AlertOctagon, iconClass: "text-[#ba1a1a]", bg: "bg-[#fff4f2]" },
  warning: { icon: AlertTriangle, iconClass: "text-[#b45309]", bg: "bg-[#fff8ec]" },
  positive: { icon: TrendingUp, iconClass: "text-[#1b6d3a]", bg: "bg-[#f0fbf3]" },
  info: { icon: Info, iconClass: "text-[#00236f]", bg: "bg-[#f6fafe]" },
}

export default function InsightsPanel({
  insights,
  onNavigate,
}: {
  insights: Insight[]
  onNavigate: (v: View) => void
}) {
  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm flex flex-col overflow-hidden h-full">
      <div className="px-5 py-3 border-b border-[#c5c5d3] bg-[#f6fafe] flex items-center gap-2">
        <Lightbulb size={18} className="text-[#00236f]" />
        <h2 className="text-base font-semibold text-[#171c1f]">
          Key Insights &amp; Next Steps
        </h2>
        <span className="ml-auto text-xs text-[#757682]">
          {insights.length} item{insights.length === 1 ? "" : "s"}
        </span>
      </div>
      {insights.length === 0 ? (
        <div className="p-8 text-center text-sm text-[#757682]">
          Nothing needs your attention right now. Great work!
        </div>
      ) : (
        <ul className="divide-y divide-[#eaeef2] max-h-[340px] lg:max-h-none flex-1 min-h-0 overflow-y-auto">
          {insights.map((ins) => {
            const { icon: Icon, iconClass, bg } = toneStyles[ins.tone]
            return (
              <li key={ins.id} className="px-5 py-3 flex items-start gap-3">
                <div className={`p-1.5 rounded-lg shrink-0 ${bg}`}>
                  <Icon size={16} className={iconClass} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#171c1f]">
                    {ins.title}
                  </p>
                  <p className="text-xs text-[#444651] mt-0.5">{ins.detail}</p>
                </div>
                {ins.action && (
                  <button
                    onClick={() => onNavigate(ins.action!.view)}
                    className="shrink-0 text-xs font-semibold text-[#00236f] hover:bg-[#f0f4f8] px-2 py-1 rounded flex items-center gap-1 transition-colors"
                  >
                    {ins.action.label}
                    <ArrowRight size={14} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
