// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useState } from "react"
import { WifiOff } from "lucide-react"
import type { AgentTask } from "../payload-types"
import type { View } from "./shell/types"
import { loadStudents } from "../lib/studentStorage"
import AssistantCard from "./assistants/AssistantCard"
import ReviewQueue from "./assistants/ReviewQueue"
import { timeAgo } from "./assistants/time"
import { useAssistants } from "./assistants/useAssistants"

const STATUS_STYLE: Record<AgentTask["status"], string> = {
  queued: "bg-[#eaeef2] text-[#444651]",
  running: "bg-[#fff4d6] text-[#7a5900]",
  needs_review: "bg-[#d0e1fb] text-[#00236f]",
  done: "bg-[#dff3e0] text-[#1b5e20]",
  failed: "bg-[#ffdad6] text-[#93000a]",
  dismissed: "bg-[#eaeef2] text-[#757682]",
}

const STATUS_LABEL: Record<AgentTask["status"], string> = {
  queued: "Queued",
  running: "Working",
  needs_review: "Needs review",
  done: "Done",
  failed: "Failed",
  dismissed: "Dismissed",
}

export default function AssistantsView({
  onNavigate,
  onOpenStudent,
  onGenerateReport,
}: {
  onNavigate: (v: View) => void
  onOpenStudent: (s: { id: string; name: string }) => void
  onGenerateReport: (s: { id: string; name: string }) => void
}) {
  const { assistants, online, tasks, refresh, now } = useAssistants()
  const [names, setNames] = useState<Map<string, string>>(new Map())

  useEffect(() => {
    loadStudents()
      .then((list) => setNames(new Map(list.map((s) => [s.id, s.fullName]))))
      .catch(() => {})
  }, [])

  const review = tasks.filter((t) => t.status === "needs_review")
  const activity = tasks.filter((t) => t.status !== "needs_review").slice(0, 15)

  const resolve = async (task: AgentTask, status: "done" | "dismissed") => {
    await fetch("/api/agent-tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: task.id, status }),
    }).catch(() => {})
    await refresh()
  }

  const open = (task: AgentTask) => {
    const student = task.studentId ? { id: task.studentId, name: names.get(task.studentId) ?? task.studentId } : null
    if (task.targetView === "student" && student) onOpenStudent(student)
    else if (task.targetView === "reports" && student) onGenerateReport(student)
    else if (task.targetView) onNavigate(task.targetView as View)
  }

  return (
    <div className="p-6 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div>
        <h1 className="text-xl font-bold text-[#00236f]">My Assistants</h1>
        <p className="text-sm text-[#444651]">
          Your assistants handle routine work as data arrives. Anything important waits here for your review.
        </p>
      </div>

      {online === false && (
        <div className="px-4 py-2 rounded-lg border border-[#ba1a1a] bg-[#ffdad6] text-sm text-[#93000a] flex items-center gap-2">
          <WifiOff size={14} /> The assistants are offline. Start the backend gateway to resume their work.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {assistants.map((a) => (
          <AssistantCard key={a.name} assistant={a} tasks={tasks} now={now} />
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ReviewQueue tasks={review} assistants={assistants} now={now} onOpen={open} onResolve={resolve} />

        <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm">
          <div className="px-5 py-4 border-b border-[#eaeef2]">
            <h3 className="text-sm font-bold text-[#00236f]">Recent activity</h3>
          </div>
          {activity.length === 0 ? (
            <p className="px-5 py-6 text-sm text-[#757682]">No activity yet.</p>
          ) : (
            <ul className="divide-y divide-[#eaeef2] max-h-[480px] overflow-y-auto">
              {activity.map((t) => (
                <li key={t.id} className="px-5 py-3 flex items-start gap-3">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${STATUS_STYLE[t.status]}`}>
                    {STATUS_LABEL[t.status]}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-[#171c1f]">{t.title}</p>
                    {t.summary && <p className="text-xs text-[#444651] mt-0.5 line-clamp-2">{t.summary}</p>}
                  </div>
                  <span className="text-[11px] text-[#757682] shrink-0">{timeAgo(t.updatedAt, now)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
