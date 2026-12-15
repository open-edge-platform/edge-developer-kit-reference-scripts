// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { ArrowRight, Check, X } from "lucide-react"
import type { AgentTask } from "../../payload-types"
import { iconFor, type AssistantProfile } from "./useAssistants"
import { timeAgo } from "./time"

export default function ReviewQueue({
  tasks,
  assistants,
  now,
  onOpen,
  onResolve,
}: {
  tasks: AgentTask[]
  assistants: AssistantProfile[]
  now: number
  onOpen: (task: AgentTask) => void
  onResolve: (task: AgentTask, status: "done" | "dismissed") => void
}) {
  const byName = new Map(assistants.map((a) => [a.name, a]))

  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm">
      <div className="px-5 py-4 border-b border-[#eaeef2] flex items-center justify-between">
        <h3 className="text-sm font-bold text-[#00236f]">Needs your review</h3>
        <span className="text-xs text-[#757682]">{tasks.length} item{tasks.length === 1 ? "" : "s"}</span>
      </div>
      {tasks.length === 0 ? (
        <p className="px-5 py-6 text-sm text-[#757682]">Nothing waiting for you. Your assistants will add items here.</p>
      ) : (
        <ul className="divide-y divide-[#eaeef2] max-h-[480px] overflow-y-auto">
          {tasks.map((task) => {
            const assistant = byName.get(task.agent)
            const Icon = iconFor(assistant?.icon)
            return (
              <li key={task.id} className="px-5 py-3 flex items-start gap-3">
                <Icon size={16} className="text-[#00236f] mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#171c1f]">{task.title}</p>
                  {task.summary && <p className="text-xs text-[#444651] mt-0.5 line-clamp-2">{task.summary}</p>}
                  <p className="text-[11px] text-[#757682] mt-1">
                    {assistant?.title ?? task.agent} · {timeAgo(task.updatedAt, now)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {task.targetView && (
                    <button
                      onClick={() => onOpen(task)}
                      className="px-2 py-1 rounded-md text-xs font-semibold text-[#00236f] hover:bg-[#d0e1fb] flex items-center gap-1"
                    >
                      Open <ArrowRight size={12} />
                    </button>
                  )}
                  <button
                    onClick={() => onResolve(task, "done")}
                    title="Mark as reviewed"
                    className="p-1 rounded-md text-[#1b5e20] hover:bg-[#dff3e0]"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    onClick={() => onResolve(task, "dismissed")}
                    title="Dismiss"
                    className="p-1 rounded-md text-[#757682] hover:bg-[#eaeef2]"
                  >
                    <X size={14} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
