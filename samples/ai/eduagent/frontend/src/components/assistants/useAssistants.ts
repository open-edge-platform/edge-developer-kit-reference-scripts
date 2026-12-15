// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useCallback, useEffect, useState } from "react"
import { BookOpen, ClipboardCheck, Eye, FileText, MessageSquare, Bot, type LucideIcon } from "lucide-react"
import type { AgentTask } from "../../payload-types"

export type AssistantProfile = {
  name: AgentTask["agent"]
  title: string
  description: string
  duties: string[]
  icon: string
}

const ASSISTANT_ICONS: Record<string, LucideIcon> = {
  Eye,
  FileText,
  ClipboardCheck,
  MessageSquare,
  BookOpen,
}

export function iconFor(name: string | undefined): LucideIcon {
  return (name && ASSISTANT_ICONS[name]) || Bot
}

const POLL_MS = 10_000

/** Polls assistant profiles and their task list. */
export function useAssistants() {
  const [assistants, setAssistants] = useState<AssistantProfile[]>([])
  const [online, setOnline] = useState<boolean | null>(null)
  const [tasks, setTasks] = useState<AgentTask[]>([])
  const [now, setNow] = useState(0)

  const refresh = useCallback(async () => {
    const [agentsRes, tasksRes] = await Promise.allSettled([
      fetch("/api/agents").then((r) => r.json() as Promise<{ assistants: AssistantProfile[]; online: boolean }>),
      fetch("/api/agent-tasks").then((r) => r.json() as Promise<{ tasks: AgentTask[] }>),
    ])
    setNow(Date.now())
    if (agentsRes.status === "fulfilled") {
      setOnline(agentsRes.value.online)
      if (agentsRes.value.assistants.length) setAssistants(agentsRes.value.assistants)
    } else {
      setOnline(false)
    }
    if (tasksRes.status === "fulfilled") setTasks(tasksRes.value.tasks ?? [])
  }, [])

  useEffect(() => {
    refresh()
    const id = setInterval(() => refresh(), POLL_MS)
    return () => clearInterval(id)
  }, [refresh])

  const reviewCount = tasks.filter((t) => t.status === "needs_review").length

  return { assistants, online, tasks, reviewCount, refresh, now }
}
