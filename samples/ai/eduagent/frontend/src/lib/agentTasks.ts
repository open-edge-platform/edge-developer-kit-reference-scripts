// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload, type Where } from "payload"
import config from "@payload-config"
import type { AgentTask } from "../payload-types"
import { callWorkflow, generateInsight } from "./assistants"
import { loadAssistantSettings } from "./assistantSettings"

// Server-only dispatcher: lets the assistants act on events and records their
// work in the "agent-tasks" collection. Jobs run one at a time because a single
// local LLM serves every assistant.

type AgentName = AgentTask["agent"]
type Trigger = NonNullable<AgentTask["trigger"]>
type JobResult = { status: "done" | "needs_review"; summary?: string }

interface Job {
  agent: AgentName
  kind: string
  title: string
  trigger: Trigger
  studentId?: string
  targetView?: string
  run: () => Promise<JobResult>
}

const COOLDOWN_MS = 10 * 60_000
// Queued/running tasks older than this are treated as orphaned (e.g. server restart).
const STALE_MS = 30 * 60_000

const state = globalThis as unknown as { __agentQueue?: Promise<void>; __enqueueLock?: Promise<void> }

async function db() {
  return getPayload({ config })
}

function clip(text: string, max = 400) {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text
}

/** The queue lives in memory, so tasks left queued/running by a previous server process will never finish. */
export async function failOrphanedTasks() {
  const payload = await db()
  await payload.update({
    collection: "agent-tasks",
    where: { status: { in: ["queued", "running"] } },
    data: {
      status: "failed",
      summary: "Interrupted by a server restart. Run it again.",
      completedAt: new Date().toISOString(),
    },
  })
}

async function isDuplicate(kind: string): Promise<boolean> {
  const payload = await db()
  const now = Date.now()
  const where: Where = {
    and: [
      { kind: { equals: kind } },
      {
        or: [
          {
            and: [
              { status: { in: ["queued", "running"] } },
              { updatedAt: { greater_than: new Date(now - STALE_MS).toISOString() } },
            ],
          },
          {
            and: [
              { status: { in: ["done", "needs_review"] } },
              { updatedAt: { greater_than: new Date(now - COOLDOWN_MS).toISOString() } },
            ],
          },
        ],
      },
    ],
  }
  const found = await payload.find({ collection: "agent-tasks", where, limit: 1 })
  return found.docs.length > 0
}

async function execute(id: number, job: Job) {
  const payload = await db()
  await payload.update({ collection: "agent-tasks", id, data: { status: "running" } })
  try {
    const result = await job.run()
    await payload.update({
      collection: "agent-tasks",
      id,
      data: { status: result.status, summary: result.summary ?? "", completedAt: new Date().toISOString() },
    })
  } catch (err) {
    await payload.update({
      collection: "agent-tasks",
      id,
      data: {
        status: "failed",
        summary: clip(err instanceof Error ? err.message : String(err)),
        completedAt: new Date().toISOString(),
      },
    })
  }
}

/** Queue a job unless the same kind of work is already queued or was just done. */
function enqueue(job: Job, { force = false } = {}): Promise<AgentTask | null> {
  // Serialise the duplicate check + create so concurrent events cannot both pass it.
  const result = (state.__enqueueLock ?? Promise.resolve()).then(async () => {
    if (!force && (await isDuplicate(job.kind))) return null
    const payload = await db()
    const task = await payload.create({
      collection: "agent-tasks",
      data: {
        agent: job.agent,
        kind: job.kind,
        title: job.title,
        status: "queued",
        trigger: job.trigger,
        studentId: job.studentId ?? "",
        targetView: job.targetView ?? "",
      },
    })
    state.__agentQueue = (state.__agentQueue ?? Promise.resolve())
      .then(() => execute(task.id, job))
      .catch(() => {})
    return task
  })
  state.__enqueueLock = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

/** Record work that already finished outside the queue (e.g. an exam just marked). */
export async function recordTask(data: Omit<AgentTask, "id" | "createdAt" | "updatedAt">) {
  const payload = await db()
  return payload.create({ collection: "agent-tasks", data })
}

/** Create a review item, or refresh the open one of the same kind. */
export async function upsertReview(data: Omit<AgentTask, "id" | "createdAt" | "updatedAt" | "status">) {
  const payload = await db()
  const open = await payload.find({
    collection: "agent-tasks",
    where: { and: [{ kind: { equals: data.kind } }, { status: { equals: "needs_review" } }] },
    limit: 1,
  })
  if (open.docs.length) {
    return payload.update({
      collection: "agent-tasks",
      id: open.docs[0]!.id,
      data: { title: data.title, summary: data.summary, completedAt: data.completedAt },
    })
  }
  return recordTask({ ...data, status: "needs_review" })
}

/** Mark open review items of a kind as done, e.g. once the teacher approves a report. */
export async function resolveTasks(kind: string) {
  const payload = await db()
  await payload.update({
    collection: "agent-tasks",
    where: { and: [{ kind: { equals: kind } }, { status: { equals: "needs_review" } }] },
    data: { status: "done", completedAt: new Date().toISOString() },
  })
}

// ─── Events ──────────────────────────────────────────────────────────────────

type EarlyWarningFlag = { studentId: string; name: string; severity: "high" | "watch"; reason: string }

async function raiseAlerts(flags: EarlyWarningFlag[], trigger: Trigger) {
  for (const flag of flags) {
    await upsertReview({
      agent: "insight",
      kind: `alert:${flag.studentId}`,
      title: `${flag.severity === "high" ? "High risk" : "Watch"}: ${flag.name}`,
      summary: flag.reason,
      trigger,
      studentId: flag.studentId,
      targetView: "student",
      completedAt: new Date().toISOString(),
    })
  }
  // Close open alerts for students who no longer meet the (possibly changed) rules.
  const flagged = new Set(flags.map((f) => `alert:${f.studentId}`))
  const payload = await db()
  const open = await payload.find({
    collection: "agent-tasks",
    where: { and: [{ kind: { like: "alert:" } }, { status: { equals: "needs_review" } }] },
    limit: 1000,
    pagination: false,
  })
  for (const task of open.docs) {
    if (!task.kind.startsWith("alert:") || flagged.has(task.kind)) continue
    await payload.update({
      collection: "agent-tasks",
      id: task.id,
      data: { status: "done", summary: "No longer meets the alert rules.", completedAt: new Date().toISOString() },
    })
  }
}

/** Class Monitor Assistant: scan the class with the teacher's alert rules. */
export function queueEarlyWarning(trigger: Trigger, { force = false } = {}) {
  return enqueue(
    {
      agent: "insight",
      kind: "insight:early_warning",
      title: "Early-warning scan",
      trigger,
      targetView: "assistants",
      run: async () => {
        const res = await callWorkflow<{ response: string; flags: EarlyWarningFlag[] }>("/workflows/insight", {
          domain: "early_warning",
        })
        await raiseAlerts(res.flags ?? [], trigger)
        return { status: "done", summary: clip(res.response) }
      },
    },
    { force },
  )
}

const DOMAIN_LABEL = { attendance: "attendance", behavioral: "behaviour", mastery: "mastery" } as const
type InsightDomainKey = keyof typeof DOMAIN_LABEL
export const CLASS_DOMAINS = Object.keys(DOMAIN_LABEL) as InsightDomainKey[]

/** Class Monitor Assistant: refresh one class-level insight. */
export function queueClassInsight(domain: InsightDomainKey, trigger: Trigger) {
  return enqueue({
    agent: "insight",
    kind: `insight:${domain}:class`,
    title: `Refreshed class ${DOMAIN_LABEL[domain]} insight`,
    trigger,
    targetView: domain,
    run: async () => {
      const { insight } = await generateInsight(domain)
      return { status: "done", summary: clip(insight) }
    },
  })
}

/** Class Monitor Assistant: refresh the class insight, then rescan for at-risk students. */
export async function onDataChanged(domain: InsightDomainKey, trigger: Trigger) {
  const settings = await loadAssistantSettings()
  if (!settings.classMonitorAutoRun) return
  await queueClassInsight(domain, trigger)
  await queueEarlyWarning(trigger)
}
