// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { CheckCircle2, Loader2 } from "lucide-react"
import type { AgentTask } from "../../payload-types"
import { iconFor, type AssistantProfile } from "./useAssistants"
import { timeAgo } from "./time"

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const STALE_MS = 30 * 60_000

export default function AssistantCard({
  assistant,
  tasks,
  now,
}: {
  assistant: AssistantProfile
  tasks: AgentTask[]
  now: number
}) {
  const Icon = iconFor(assistant.icon)
  const mine = tasks.filter((t) => t.agent === assistant.name)
  const working = mine.some(
    (t) => (t.status === "queued" || t.status === "running") && now - new Date(t.updatedAt).getTime() < STALE_MS,
  )
  const doneThisWeek = mine.filter(
    (t) =>
      (t.status === "done" || t.status === "needs_review") &&
      t.completedAt &&
      now - new Date(t.completedAt).getTime() < WEEK_MS,
  ).length
  const last = mine[0]

  return (
    <div className="bg-white rounded-xl p-5 border border-[#c5c5d3] shadow-sm flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#d0e1fb] flex items-center justify-center shrink-0">
          <Icon size={20} className="text-[#00236f]" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-bold text-[#00236f]">{assistant.title}</h3>
          <p className="text-xs text-[#444651] mt-0.5">{assistant.description}</p>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold flex items-center gap-1 shrink-0 ${
            working ? "bg-[#fff4d6] text-[#7a5900]" : "bg-[#dff3e0] text-[#1b5e20]"
          }`}
        >
          {working ? <Loader2 size={10} className="animate-spin" /> : <CheckCircle2 size={10} />}
          {working ? "Working" : "Idle"}
        </span>
      </div>

      <ul className="flex flex-col gap-1">
        {assistant.duties.map((d) => (
          <li key={d} className="text-xs text-[#444651] flex gap-2">
            <span className="text-[#757682]">•</span>
            {d}
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-3 border-t border-[#eaeef2] flex items-center justify-between text-[11px] text-[#757682]">
        <span className="truncate pr-2">
          {last ? `Last: ${last.title} · ${timeAgo(last.updatedAt, now)}` : "No activity yet"}
        </span>
        <span className="font-semibold text-[#00236f] shrink-0">{doneThisWeek} this week</span>
      </div>
    </div>
  )
}
