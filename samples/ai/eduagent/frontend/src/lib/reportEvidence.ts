// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

// Shared (client + server): evidence snapshot types, report content, and the
// checks that tie every statement in a report back to the evidence.

export type Language = "english"

export interface EvidenceFact {
  id: string
  domain: string
  label: string
  value: string
  detail: string
  source: string
}

export interface MasterySubject {
  id: string
  subject: string
  term?: string | null
  level: number
  examGrade?: string | null
  mastered?: number | null
  total?: number | null
  rate?: number | null
  nextTarget?: { standardCode?: string; description?: string; requiredLevel?: number } | null
}

export interface ReportEvidence {
  version: number
  capturedAt: string
  period: { from: string; to: string }
  student: { studentId?: string; fullName?: string; grade?: string; classSection?: string }
  attendance: {
    rate: number
    attended?: number
    total?: number
    absent?: number
    late?: number
    standing?: string
    monthly: { month: string; rate: number }[]
  } | null
  behaviour: {
    overall: number
    label?: string
    weeks?: number
    categories: Record<string, number>
    trend: { week: string; avg: number }[]
    direction?: "improving" | "declining" | "steady"
  } | null
  mastery: MasterySubject[]
  exams: { id: string; date: string; awarded?: number; max?: number; percentage?: number; passed: boolean }[]
  classComparison: { attendanceRate?: number; behaviourAvg?: number }
  previous?: { reportDate: string; attendanceRate?: number; behaviorAvg?: number }
  risk: { level: "None" | "Watch" | "High"; reasons: Statement[] }
  facts: EvidenceFact[]
}

export interface Statement {
  text: string
  evidence: string[]
}

export type Owner = "teacher" | "student" | "parent"
export interface ActionStatement extends Statement {
  owner: Owner
}

export interface TeacherView {
  summary: Statement
  strengths: Statement[]
  concerns: Statement[]
  actions: ActionStatement[]
}

export interface ParentView {
  headline: Statement
  strengths: Statement[]
  focus: Statement[]
  home: Statement[]
}

export interface ReportContent {
  language: Language
  teacher: TeacherView
  parent: ParentView
  fallback?: boolean
}

export type ViewName = "teacher" | "parent"

export interface ReportCheck {
  level: "error" | "warning"
  view: ViewName
  section: string
  index: number
  message: string
}

/** A stored report as returned by /api/reports/generate/[studentId]. */
export interface ReportRecord {
  studentId: string
  status: "pending" | "approved"
  generatedAt: string | null
  approvedAt: string | null
  approvedBy: string | null
  teacherNotes: string | null
  summaryText: string | null
  evidence: ReportEvidence | null
  evidenceHash: string | null
  aiDraft: ReportContent | null
  content: ReportContent | null
  model: string | null
  approvalHash: string | null
  approvedWithIssues: number | null
  // "verified": stored hashes match the stored data; "modified": they do not
  integrity: "verified" | "modified" | "unavailable"
}

// ─── Sanitising untrusted content (PATCH body, LLM output) ───────────────────

const MAX_TEXT = 1200
const MAX_ITEMS = 8
const OWNERS: Owner[] = ["teacher", "student", "parent"]

function cleanStatement(raw: unknown): Statement {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const text = typeof obj.text === "string" ? obj.text.slice(0, MAX_TEXT) : ""
  const evidence = Array.isArray(obj.evidence)
    ? [...new Set(obj.evidence.filter((e): e is string => typeof e === "string").map((e) => e.trim().slice(0, 40)))]
      .filter(Boolean)
      .slice(0, MAX_ITEMS)
    : []
  return { text, evidence }
}

function cleanList(raw: unknown): Statement[] {
  return Array.isArray(raw) ? raw.slice(0, MAX_ITEMS).map(cleanStatement) : []
}

export function sanitizeContent(raw: unknown): ReportContent | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  const teacher = (obj.teacher ?? {}) as Record<string, unknown>
  const parent = (obj.parent ?? {}) as Record<string, unknown>
  return {
    language: "english",
    fallback: obj.fallback === true,
    teacher: {
      summary: cleanStatement(teacher.summary),
      strengths: cleanList(teacher.strengths),
      concerns: cleanList(teacher.concerns),
      actions: (Array.isArray(teacher.actions) ? teacher.actions.slice(0, MAX_ITEMS) : []).map((a) => {
        const owner = (a as Record<string, unknown>)?.owner
        return { ...cleanStatement(a), owner: OWNERS.includes(owner as Owner) ? (owner as Owner) : "teacher" }
      }),
    },
    parent: {
      headline: cleanStatement(parent.headline),
      strengths: cleanList(parent.strengths),
      focus: cleanList(parent.focus),
      home: cleanList(parent.home),
    },
  }
}

// ─── Verification ─────────────────────────────────────────────────────────────

interface StatementRef {
  view: ViewName
  section: string
  index: number
  statement: Statement
  required: boolean
  needsEvidence: boolean
}

export const SECTION_TITLES: Record<ViewName, Record<string, string>> = {
  teacher: { summary: "Summary", strengths: "Strengths", concerns: "Concerns", actions: "Next steps" },
  parent: { headline: "Headline", strengths: "Strengths", focus: "Working on together", home: "Help at home" },
}

export function statementsOf(content: ReportContent): StatementRef[] {
  const out: StatementRef[] = []
  const add = (view: ViewName, section: string, list: Statement[], required = false, needsEvidence = true) =>
    list.forEach((statement, index) => out.push({ view, section, index, statement, required, needsEvidence }))
  add("teacher", "summary", [content.teacher.summary], true)
  add("teacher", "strengths", content.teacher.strengths)
  add("teacher", "concerns", content.teacher.concerns)
  add("teacher", "actions", content.teacher.actions)
  add("parent", "headline", [content.parent.headline], true)
  add("parent", "strengths", content.parent.strengths)
  add("parent", "focus", content.parent.focus)
  add("parent", "home", content.parent.home, false, false)
  return out
}

const NUMBER = /\d+(?:[.,]\d+)?/g
const JARGON = /\b(L[1-6]|[Ss]tandard [Cc]ode)\b/

function numbersIn(text: string): number[] {
  return (text.match(NUMBER) ?? []).map((n) => parseFloat(n.replace(",", "."))).filter(Number.isFinite)
}

function factNumbers(facts: EvidenceFact[]): number[] {
  return facts.flatMap((f) => numbersIn(`${f.label} ${f.value} ${f.detail}`))
}

function matches(n: number, pool: number[]): boolean {
  return pool.some((m) => Math.abs(n - m) < 0.051 || Math.round(m) === n || Math.round(m * 10) / 10 === n)
}

/** Check every statement against the evidence; errors should be fixed before approval. */
export function verifyReport(content: ReportContent, evidence: ReportEvidence | null): ReportCheck[] {
  const checks: ReportCheck[] = []
  const facts = evidence?.facts ?? []
  const byId = new Map(facts.map((f) => [f.id, f]))
  const allNumbers = [
    ...factNumbers(facts),
    ...(evidence?.risk.reasons ?? []).flatMap((r) => numbersIn(r.text)),
  ]

  for (const ref of statementsOf(content)) {
    const { view, section, index, statement } = ref
    const push = (level: ReportCheck["level"], message: string) =>
      checks.push({ level, view, section, index, message })
    const text = statement.text.trim()
    if (!text) {
      if (ref.required) push("error", "This statement is required.")
      else push("warning", "Empty statement will be left out.")
      continue
    }

    const unknown = statement.evidence.filter((id) => !byId.has(id))
    if (unknown.length) push("error", `Cites evidence that does not exist: ${unknown.join(", ")}.`)
    if (ref.needsEvidence && statement.evidence.length === unknown.length)
      push("warning", "No evidence cited. Link the data this statement is based on.")

    const cited = statement.evidence.map((id) => byId.get(id)).filter((f): f is EvidenceFact => Boolean(f))
    const citedNumbers = factNumbers(cited)
    for (const n of numbersIn(text)) {
      // Small whole numbers are usually counts ("two weeks", "Term 1")
      if (Number.isInteger(n) && n <= 10) continue
      if (matches(n, citedNumbers)) continue
      if (matches(n, allNumbers))
        push("warning", `"${n}" appears in the evidence but not in the evidence this statement cites.`)
      else push("error", `"${n}" does not match any recorded data.`)
    }

    if (view === "parent" && JARGON.test(text))
      push("warning", "Uses internal level or standard codes (e.g. L3, standard code) that parents may not understand.")
  }
  return checks
}

/** Drop empty optional statements before saving or printing. */
export function compactContent(content: ReportContent): ReportContent {
  const keep = <T extends Statement>(list: T[]) => list.filter((s) => s.text.trim())
  return {
    ...content,
    teacher: {
      ...content.teacher,
      strengths: keep(content.teacher.strengths),
      concerns: keep(content.teacher.concerns),
      actions: keep(content.teacher.actions),
    },
    parent: {
      ...content.parent,
      strengths: keep(content.parent.strengths),
      focus: keep(content.parent.focus),
      home: keep(content.parent.home),
    },
  }
}

/** How many statements the teacher changed from the AI draft. */
export function countEdits(draft: ReportContent | null, content: ReportContent): { edited: number; total: number } {
  const after = statementsOf(content)
  if (!draft) return { edited: 0, total: after.length }
  const before = new Map(statementsOf(draft).map((r) => [`${r.view}.${r.section}.${r.index}`, r.statement]))
  let edited = 0
  for (const r of after) {
    const old = before.get(`${r.view}.${r.section}.${r.index}`)
    if (!old || old.text !== r.statement.text || old.evidence.join() !== r.statement.evidence.join()) edited++
  }
  edited += Math.max(0, before.size - after.length)
  return { edited, total: after.length }
}

/** Plain-text teacher view stored as summaryText for chat answers and older consumers. */
export function renderTeacherText(content: ReportContent): string {
  const t = content.teacher
  const lines = ["Summary", t.summary.text]
  const sections: [string, Statement[]][] = [
    ["Strengths", t.strengths],
    ["Concerns", t.concerns],
    ["Next steps", t.actions],
  ]
  for (const [title, list] of sections) {
    const items = list.filter((s) => s.text.trim())
    if (items.length) lines.push("", title, ...items.map((s) => `- ${s.text}`))
  }
  return lines.join("\n")
}

/** JSON with sorted keys, so the same data always hashes the same. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
      .join(",")}}`
  }
  return JSON.stringify(value ?? null)
}

// ─── Plain-language labels for parents ───────────────────────────────────────

export type Tone = "good" | "watch" | "support" | "none"

export const TONE_RGB: Record<Tone, [number, number, number]> = {
  good: [22, 163, 74],
  watch: [217, 119, 6],
  support: [220, 38, 38],
  none: [148, 163, 184],
}

const LEVEL_PLAIN: Record<Language, Record<number, string>> = {
  english: {
    1: "Beginning: knows the basic facts",
    2: "Beginning: understands the basic ideas",
    3: "Developing: can use the skills in familiar tasks",
    4: "Secure: can use the skills in new situations",
    5: "Strong: can explain and justify their work",
    6: "Excellent: uses the skills creatively and independently",
  },
}

export const LABELS = {
  english: {
    title: "Progress Report",
    period: "Reporting period",
    glance: "At a glance",
    attendance: "Attendance",
    behaviour: "Behaviour & attitude",
    learning: "Learning progress",
    strengths: "What is going well",
    focus: "What we are working on together",
    home: "How you can help at home",
    teacherComment: "Teacher's comment",
    nextStep: "Next step",
    classAverage: "class average",
    lastReport: "last report",
    daysAttended: (a: number | undefined, t: number | undefined) => `${a ?? "-"} of ${t ?? "-"} school days`,
    notAssessed: "Not yet assessed",
    approvedBy: "Reviewed and approved by",
    approvedOn: "on",
    draft: "DRAFT - not yet approved by the teacher",
    aiNote:
      "This report was drafted with AI assistance from school records, then checked, edited and approved by the class teacher.",
    contact: "If you have any questions, please contact the class teacher.",
    ack: "Parent acknowledgement",
    ackLine: "I have read this report.",
    signature: "Signature",
    date: "Date",
    comments: "Comments (optional)",
    verification: "Verification code",
    behaviourCats: {
      participation: "Taking part in class",
      collaboration: "Working with others",
      discipline: "Following rules",
      responsibility: "Responsibility",
    } as Record<string, string>,
  },
}

const STATUS: Record<Language, Record<Exclude<Tone, "none">, { attendance: string; mastery: string }>> = {
  english: {
    good: { attendance: "Good", mastery: "On track" },
    watch: { attendance: "Needs attention", mastery: "Developing" },
    support: { attendance: "Concern", mastery: "Needs support" },
  },
}

const BEHAVIOUR_PLAIN: Record<Language, Record<number, string>> = {
  english: { 1: "Needs support", 2: "Developing", 3: "Consistent", 4: "Excellent" },
}

export function attendanceStatus(rate: number, lang: Language): { tone: Tone; label: string } {
  const tone: Tone = rate >= 90 ? "good" : rate >= 75 ? "watch" : "support"
  return { tone, label: STATUS[lang][tone].attendance }
}

export function masteryStatus(level: number, lang: Language): { tone: Tone; label: string; meaning: string } {
  if (!level) return { tone: "none", label: LABELS[lang].notAssessed, meaning: "" }
  const tone: Tone = level >= 4 ? "good" : level === 3 ? "watch" : "support"
  return { tone, label: STATUS[lang][tone].mastery, meaning: LEVEL_PLAIN[lang][level] ?? "" }
}

export function behaviourStatus(avg: number, lang: Language): { tone: Tone; label: string } {
  const level = Math.min(4, Math.max(1, Math.round(avg)))
  const tone: Tone = level >= 3 ? "good" : level === 2 ? "watch" : "support"
  return { tone, label: BEHAVIOUR_PLAIN[lang][level] }
}

const MONTHS: Record<Language, string[]> = {
  english: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
}

export function periodLabel(period: { from: string; to: string } | undefined, lang: Language): string {
  const fmt = (p: string) => {
    const m = /^(\d{4})-(\d{2})$/.exec(p)
    return m ? `${MONTHS[lang][Number(m[2]) - 1]} ${m[1]}` : p
  }
  if (!period?.from) return "-"
  return period.from === period.to ? fmt(period.from) : `${fmt(period.from)} - ${fmt(period.to)}`
}

export function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}
