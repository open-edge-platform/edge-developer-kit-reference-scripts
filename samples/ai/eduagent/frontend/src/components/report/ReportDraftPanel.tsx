// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { AlertTriangle, RefreshCw, Sparkles } from "lucide-react"
import {
  LABELS,
  SECTION_TITLES,
  attendanceStatus,
  behaviourStatus,
  fmtNum,
  masteryStatus,
  type ReportCheck,
  type ReportContent,
  type ReportEvidence,
  type ReportRecord,
  type Tone,
  type ViewName,
} from "../../lib/reportEvidence"
import EvidencePanel from "./EvidencePanel"
import { EvidenceChip, StatementEditor, StatementList, type FactMap } from "./StatementEditor"

export type ReportTab = ViewName | "evidence"

const TONE_BG: Record<Tone, string> = {
  good: "bg-[#16a34a]",
  watch: "bg-[#d97706]",
  support: "bg-[#dc2626]",
  none: "bg-[#94a3b8]",
}

function Dot({ tone }: { tone: Tone }) {
  return <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${TONE_BG[tone]}`} />
}

function countLabel(checks: ReportCheck[]) {
  const errors = checks.filter((c) => c.level === "error").length
  const warnings = checks.length - errors
  return (
    <>
      {errors > 0 && (
        <span className="ml-1.5 rounded-full bg-[#ba1a1a] px-1.5 text-[10px] font-bold text-white">{errors}</span>
      )}
      {warnings > 0 && (
        <span className="ml-1 rounded-full bg-[#f39461] px-1.5 text-[10px] font-bold text-[#3a1500]">{warnings}</span>
      )}
    </>
  )
}

function ParentTab({
  content,
  evidence,
  onChange,
  facts,
  checks,
  readOnly,
}: {
  content: ReportContent
  evidence: ReportEvidence
  onChange: (c: ReportContent) => void
  facts: FactMap
  checks: ReportCheck[]
  readOnly: boolean
}) {
  const lang = content.language
  const L = LABELS[lang]
  const p = content.parent
  const set = (patch: Partial<ReportContent["parent"]>) => onChange({ ...content, parent: { ...p, ...patch } })
  const sectionChecks = (section: string) => checks.filter((c) => c.view === "parent" && c.section === section)
  const att = evidence.attendance ? attendanceStatus(evidence.attendance.rate, lang) : null
  const beh = evidence.behaviour ? behaviourStatus(evidence.behaviour.overall, lang) : null

  return (
    <div className="space-y-5">
      <p className="text-xs text-[#757682]">
        What families see on page 1 of the PDF. The status panels are generated from the evidence and cannot be
        edited; the wording below can.
      </p>

      <section className="space-y-2">
        <h5 className="text-xs font-semibold tracking-widest uppercase text-[#444651]">{SECTION_TITLES.parent.headline}</h5>
        <StatementEditor
          statement={p.headline}
          onChange={(s) => set({ headline: s })}
          facts={facts}
          checks={sectionChecks("headline")}
          readOnly={readOnly}
          emphasis
          placeholder="One sentence: what is going well and what we are working on together."
        />
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-lg border border-[#dfe3e7] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#757682]">{L.attendance}</p>
          {att && evidence.attendance ? (
            <>
              <p className="mt-1 flex items-center gap-2 font-semibold text-[#171c1f]">
                <Dot tone={att.tone} /> {att.label}
              </p>
              <p className="text-xs text-[#444651]">
                {fmtNum(evidence.attendance.rate)}% · {L.daysAttended(evidence.attendance.attended, evidence.attendance.total)}
              </p>
              {evidence.classComparison.attendanceRate != null && (
                <p className="text-xs text-[#757682]">
                  {L.classAverage}: {fmtNum(evidence.classComparison.attendanceRate)}%
                </p>
              )}
              {evidence.previous?.attendanceRate != null && (
                <p className="text-xs text-[#757682]">
                  {L.lastReport}: {fmtNum(evidence.previous.attendanceRate)}%
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-[#757682]">-</p>
          )}
        </div>
        <div className="rounded-lg border border-[#dfe3e7] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#757682]">{L.behaviour}</p>
          {beh && evidence.behaviour ? (
            <>
              <p className="mt-1 flex items-center gap-2 font-semibold text-[#171c1f]">
                <Dot tone={beh.tone} /> {beh.label}
              </p>
              <ul className="text-xs text-[#444651]">
                {Object.entries(evidence.behaviour.categories).map(([k, v]) => (
                  <li key={k}>
                    {L.behaviourCats[k] ?? k}: {behaviourStatus(v, lang).label}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-[#757682]">-</p>
          )}
        </div>
      </section>

      {evidence.mastery.length > 0 && (
        <section className="rounded-lg border border-[#dfe3e7] divide-y divide-[#dfe3e7]">
          <p className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#757682]">{L.learning}</p>
          {evidence.mastery.map((s) => {
            const st = masteryStatus(s.level, lang)
            return (
              <div key={s.id} className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-3 py-2 text-sm">
                <span className="font-semibold text-[#171c1f]">{s.subject}</span>
                <span className="flex items-start gap-2 text-[#171c1f]">
                  <Dot tone={st.tone} />
                  <span>
                    {st.label}
                    {st.meaning && <span className="block text-xs text-[#757682]">{st.meaning}</span>}
                  </span>
                </span>
                <span className="text-xs text-[#444651]">
                  {s.nextTarget?.description && (
                    <>
                      <span className="font-semibold">{L.nextStep}: </span>
                      {s.nextTarget.description}
                    </>
                  )}
                </span>
              </div>
            )
          })}
        </section>
      )}

      <StatementList
        title={L.strengths}
        items={p.strengths}
        onChange={(strengths) => set({ strengths })}
        facts={facts}
        checks={sectionChecks("strengths")}
        readOnly={readOnly}
        newItem={() => ({ text: "", evidence: [] })}
      />
      <StatementList
        title={L.focus}
        hint="Constructive, never alarming. Avoid curriculum codes."
        items={p.focus}
        onChange={(focus) => set({ focus })}
        facts={facts}
        checks={sectionChecks("focus")}
        readOnly={readOnly}
        newItem={() => ({ text: "", evidence: [] })}
      />
      <StatementList
        title={L.home}
        hint="Small, specific activities (10-15 minutes, no special materials)."
        items={p.home}
        onChange={(home) => set({ home })}
        facts={facts}
        checks={sectionChecks("home")}
        readOnly={readOnly}
        newItem={() => ({ text: "", evidence: [] })}
      />
    </div>
  )
}

function TeacherTab({
  content,
  evidence,
  onChange,
  facts,
  checks,
  readOnly,
}: {
  content: ReportContent
  evidence: ReportEvidence
  onChange: (c: ReportContent) => void
  facts: FactMap
  checks: ReportCheck[]
  readOnly: boolean
}) {
  const t = content.teacher
  const set = (patch: Partial<ReportContent["teacher"]>) => onChange({ ...content, teacher: { ...t, ...patch } })
  const sectionChecks = (section: string) => checks.filter((c) => c.view === "teacher" && c.section === section)
  const risk = evidence.risk
  const riskStyle =
    risk.level === "High"
      ? "bg-[#ffdad6] border-[#ba1a1a] text-[#410002]"
      : risk.level === "Watch"
        ? "bg-[#ffedd5] border-[#f39461] text-[#6e2c00]"
        : "bg-[#dcfce7] border-[#16a34a] text-[#14532d]"

  return (
    <div className="space-y-5">
      <div className={`rounded-lg border p-3 text-sm ${riskStyle}`}>
        <p className="font-semibold">Risk flag: {risk.level}</p>
        {risk.reasons.length > 0 && (
          <ul className="mt-1 space-y-1">
            {risk.reasons.map((r, i) => (
              <li key={i} className="flex flex-wrap items-center gap-1">
                {r.text}
                {r.evidence.map((id) => (
                  <EvidenceChip key={id} id={id} facts={facts} />
                ))}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-xs opacity-80">
          Rule-based from your early-warning thresholds, not decided by the AI.
        </p>
      </div>

      <section className="space-y-2">
        <h5 className="text-xs font-semibold tracking-widest uppercase text-[#444651]">{SECTION_TITLES.teacher.summary}</h5>
        <StatementEditor
          statement={t.summary}
          onChange={(s) => set({ summary: s })}
          facts={facts}
          checks={sectionChecks("summary")}
          readOnly={readOnly}
        />
      </section>
      <StatementList
        title={SECTION_TITLES.teacher.strengths}
        items={t.strengths}
        onChange={(strengths) => set({ strengths })}
        facts={facts}
        checks={sectionChecks("strengths")}
        readOnly={readOnly}
        newItem={() => ({ text: "", evidence: [] })}
      />
      <StatementList
        title={SECTION_TITLES.teacher.concerns}
        items={t.concerns}
        onChange={(concerns) => set({ concerns })}
        facts={facts}
        checks={sectionChecks("concerns")}
        readOnly={readOnly}
        newItem={() => ({ text: "", evidence: [] })}
      />
      <StatementList
        title={SECTION_TITLES.teacher.actions}
        hint="Intervention plan for next term: who does what."
        items={t.actions}
        onChange={(actions) => set({ actions })}
        facts={facts}
        checks={sectionChecks("actions")}
        readOnly={readOnly}
        newItem={() => ({ text: "", evidence: [], owner: "teacher" as const })}
      />
    </div>
  )
}

export default function ReportDraftPanel({
  report,
  content,
  onContentChange,
  checks,
  tab,
  onTabChange,
  loading,
  error,
  onRegenerate,
}: {
  report: ReportRecord | null
  content: ReportContent | null
  onContentChange: (c: ReportContent) => void
  checks: ReportCheck[]
  tab: ReportTab
  onTabChange: (t: ReportTab) => void
  loading: boolean
  error: string | null
  onRegenerate: () => void
}) {
  const readOnly = report?.status === "approved"
  const evidence = report?.evidence ?? null
  const facts: FactMap = new Map((evidence?.facts ?? []).map((f) => [f.id, f]))

  return (
    <div className="bg-[#f0f4f8] border border-[#dfe3e7] rounded-lg p-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-semibold text-[#00236f] flex items-center gap-2">
          <Sparkles size={16} className="text-[#6e2c00]" />
          Report draft
          <span className="text-xs font-normal text-[#757682]">
            · drafted by the Report Writing Assistant, reviewed by you
          </span>
        </h4>
        <button
          onClick={onRegenerate}
          disabled={loading}
          className="text-[#444651] hover:text-[#00236f] disabled:opacity-40 transition-colors"
          title={readOnly ? "Generate a new draft from fresh data" : "Regenerate draft (discards edits)"}
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-[#757682] italic animate-pulse">
          Report Writing Assistant is capturing the evidence and drafting the report…
        </p>
      ) : !report ? (
        <p className="text-sm text-[#757682] italic">
          Unable to generate the report{error ? `: ${error}` : ""}. Ensure the backend agents are running.
        </p>
      ) : !content || !evidence ? (
        <div className="space-y-2">
          <p className="flex items-center gap-2 rounded bg-[#ffedd5] px-2 py-1 text-xs text-[#6e2c00]">
            <AlertTriangle size={12} /> This report was created before evidence tracking. Regenerate to get
            parent and teacher views linked to the data.
          </p>
          <p className="text-sm text-[#171c1f] leading-relaxed whitespace-pre-wrap">{report.summaryText}</p>
        </div>
      ) : (
        <>
          {content.fallback && !readOnly && (
            <p className="mb-3 flex items-center gap-2 rounded bg-[#ffedd5] px-2 py-1 text-xs text-[#6e2c00]">
              <AlertTriangle size={12} /> The AI reply could not be fully read, so parts of this draft were built
              from a template. Please complete any empty sections.
            </p>
          )}
          <div className="mb-4 flex gap-1 border-b border-[#c5c5d3]" role="tablist">
            {(
              [
                ["parent", "Parent view", checks.filter((c) => c.view === "parent")],
                ["teacher", "Teacher view", checks.filter((c) => c.view === "teacher")],
                ["evidence", `Evidence (${evidence.facts.length})`, []],
              ] as [ReportTab, string, ReportCheck[]][]
            ).map(([key, label, tabChecks]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                onClick={() => onTabChange(key)}
                className={`-mb-px flex items-center border-b-2 px-3 py-1.5 text-sm font-semibold transition-colors ${
                  tab === key
                    ? "border-[#00236f] text-[#00236f]"
                    : "border-transparent text-[#757682] hover:text-[#171c1f]"
                }`}
              >
                {label}
                {!readOnly && countLabel(tabChecks)}
              </button>
            ))}
          </div>
          {tab === "parent" && (
            <ParentTab
              content={content}
              evidence={evidence}
              onChange={onContentChange}
              facts={facts}
              checks={checks}
              readOnly={readOnly}
            />
          )}
          {tab === "teacher" && (
            <TeacherTab
              content={content}
              evidence={evidence}
              onChange={onContentChange}
              facts={facts}
              checks={checks}
              readOnly={readOnly}
            />
          )}
          {tab === "evidence" && <EvidencePanel report={report} content={content} />}
        </>
      )}
    </div>
  )
}
