// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect, useMemo } from "react"
import { ChevronDown } from "lucide-react"
import {
  loadStudents,
  loadAttendanceStore,
  loadMasteryAssessments,
  loadStandardRecords,
  loadCurriculumStandards,
  computeMastery,
  type Student,
  type StudentMasteryResult,
} from "../lib/studentStorage"
import { getTeacherName, setTeacherName } from "../lib/teacher"
import {
  verifyReport,
  type ReportCheck,
  type ReportContent,
  type ReportRecord,
} from "../lib/reportEvidence"
import AttendanceOverview from "./report/AttendanceOverview"
import BehavioralSummary from "./report/BehavioralSummary"
import {
  fetchReport,
  loadStudentAttendance,
  loadStudentBehavioral,
} from "./report/helpers"
import LearningStandardDetail from "./report/LearningStandardDetail"
import MasteryTrajectory from "./report/MasteryTrajectory"
import ReportDraftPanel, { type ReportTab } from "./report/ReportDraftPanel"
import ReportHeader from "./report/ReportHeader"
import ReportSidebar from "./report/ReportSidebar"
import type { ApprovalState, AttStats, BehavioralRatings } from "./report/types"

export default function ReportView({
  initialStudentId,
}: {
  initialStudentId?: string
} = {}) {
  const [students, setStudents] = useState<Student[]>([])
  const [selectedId, setSelectedId] = useState(initialStudentId ?? "")
  const [approval, setApproval] = useState<ApprovalState>("pending")
  const [teacherNotes, setTeacherNotes] = useState("")

  const [behavioral, setBehavioral] = useState<BehavioralRatings | null>(null)
  const [attStats, setAttStats] = useState<AttStats | null>(null)
  const [mastery, setMastery] = useState<StudentMasteryResult[]>([])
  const [report, setReport] = useState<ReportRecord | null>(null)
  const [content, setContent] = useState<ReportContent | null>(null)
  const [dirty, setDirty] = useState(false)
  const [defaultTab, setDefaultTab] = useState<ReportTab>("parent")
  const [tab, setTab] = useState<ReportTab>("parent")
  const [approvedBy, setApprovedBy] = useState("")
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [telegramSending, setTelegramSending] = useState(false)
  const [telegramSent, setTelegramSent] = useState(false)

  useEffect(() => {
    loadStudents().then(setStudents)
    setApprovedBy(getTeacherName())
    fetch("/api/assistant-settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { reportAudience?: string } | null) => {
        const t: ReportTab = s?.reportAudience === "teacher" ? "teacher" : "parent"
        setDefaultTab(t)
        setTab(t)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (initialStudentId) setSelectedId(initialStudentId)
  }, [initialStudentId])

  const applyReport = (r: ReportRecord | null) => {
    setReport(r)
    setContent(r?.content ?? null)
    setTeacherNotes(r?.teacherNotes ?? "")
    setApproval(r?.status === "approved" ? "approved" : "pending")
    setDirty(false)
  }

  useEffect(() => {
    if (!selectedId) return
    ;(async () => {
      const [behav, store, assessmentsAll, standards, records] = await Promise.all([
        loadStudentBehavioral(selectedId),
        loadAttendanceStore(),
        loadMasteryAssessments(),
        loadCurriculumStandards(),
        loadStandardRecords(),
      ])
      setBehavioral(behav)
      setAttStats(loadStudentAttendance(selectedId, store))
      setMastery(
        computeMastery(
          assessmentsAll.filter((r) => r.studentId === selectedId),
          standards,
          records,
        ),
      )
      applyReport(null)
      setTab(defaultTab)
      setMessage(null)
      setAiError(null)
      setTelegramSent(false)
      setAiLoading(true)
      fetchReport(selectedId).then(({ report, error }) => {
        applyReport(report)
        setAiError(error)
        setAiLoading(false)
      })
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  const student = students.find((s) => s.id === selectedId) ?? null
  const checks: ReportCheck[] = useMemo(
    () => (content && report?.evidence ? verifyReport(content, report.evidence) : []),
    [content, report],
  )
  const errorCount = checks.filter((c) => c.level === "error").length
  const reportUrl = `/api/reports/generate/${encodeURIComponent(selectedId)}`

  const handleRegenerate = () => {
    if (dirty && !window.confirm("Discard your unsaved edits and draft a new report from fresh data?"))
      return
    setAiLoading(true)
    setMessage(null)
    fetchReport(selectedId, true).then(({ report, error }) => {
      if (report) applyReport(report)
      setAiError(error)
      setAiLoading(false)
    })
  }

  const handleContentChange = (c: ReportContent) => {
    setContent(c)
    setDirty(true)
  }

  const handleNotesChange = (notes: string) => {
    setTeacherNotes(notes)
    setDirty(true)
  }

  const handleSave = async () => {
    setSaving(true)
    setMessage(null)
    const res = await fetch(reportUrl, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", content: content ?? undefined, teacherNotes }),
    })
    const data = (await res.json().catch(() => ({}))) as { report?: ReportRecord; error?: string }
    if (res.ok && data.report) applyReport(data.report)
    else setMessage(data.error ?? "Could not save the draft.")
    setSaving(false)
  }

  const handleApprove = async () => {
    if (
      errorCount > 0 &&
      !window.confirm(
        `${errorCount} statement(s) do not match the recorded data. Approve anyway? This will be noted in the report's audit trail.`,
      )
    )
      return
    setSaving(true)
    setMessage(null)
    setTeacherName(approvedBy.trim())
    const res = await fetch(reportUrl, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "approve",
        content: content ?? undefined,
        teacherNotes,
        approvedBy,
        acceptIssues: errorCount > 0,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as { report?: ReportRecord; error?: string }
    if (res.ok && data.report) applyReport(data.report)
    else setMessage(data.error ?? "Could not approve the report.")
    setSaving(false)
  }

  const handleResendTelegram = async () => {
    setTelegramSending(true)
    setTelegramSent(false)
    await fetch(`${reportUrl}/telegram`, { method: "POST" })
    setTelegramSending(false)
    setTelegramSent(true)
  }

  return (
    <div className="p-6 flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto w-full flex flex-col gap-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
          <div>
            <h2 className="text-2xl font-bold text-[#171c1f] mb-1">
              Progress Insight Report
            </h2>
            <p className="text-base text-[#444651]">
              Select a student — the Report Writing Assistant captures a
              snapshot of their attendance, behaviour, mastery and exam data,
              then drafts a plain-language parent view and a teacher view with
              every statement linked to that evidence, for your review.
            </p>
          </div>

          {/* Student selector */}
          <div className="flex flex-col gap-1 shrink-0 w-full sm:w-auto">
            <label className="text-xs font-semibold text-[#444651] uppercase tracking-wider">
              Student
            </label>
            <div className="relative">
              <select
                className="appearance-none w-full sm:w-64 border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm text-[#171c1f] bg-[#f6fafe] focus:outline-none focus:ring-2 focus:ring-[#00236f] pr-8"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                <option value="">— Select student —</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#757682] pointer-events-none"
              />
            </div>
          </div>
        </div>

        {/* Empty state */}
        {!selectedId && (
          <div className="bg-[#f0f4f8] border border-[#c5c5d3] rounded-lg p-12 text-center text-[#444651] text-sm">
            {students.length === 0
              ? "No students registered yet. Add students via the Student Roster first."
              : "Select a student above to generate their progress report."}
          </div>
        )}

        {/* Report card */}
        {student && attStats && (
          <div className="bg-white border border-[#c5c5d3] shadow-sm rounded-lg p-8 relative">
            <div className="absolute top-0 left-0 w-full h-2 bg-[#00236f] rounded-t-lg" />

            <ReportHeader
              student={student}
              approval={approval}
              aiGeneratedAt={report?.generatedAt ?? null}
              aiLoading={aiLoading}
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* ── Left column ───────────────────────────────────────────── */}
              <div className="lg:col-span-2 space-y-6">
                <ReportDraftPanel
                  report={report}
                  content={content}
                  onContentChange={handleContentChange}
                  checks={checks}
                  tab={tab}
                  onTabChange={setTab}
                  loading={aiLoading}
                  error={aiError}
                  onRegenerate={handleRegenerate}
                />

                <h4 className="text-xs font-semibold tracking-widest uppercase text-[#757682]">
                  Live data (current records, may have changed since the snapshot)
                </h4>

                <MasteryTrajectory mastery={mastery} />

                {/* Behavioral + Attendance */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <BehavioralSummary behavioral={behavioral} />
                  <AttendanceOverview attStats={attStats} />
                </div>

                <LearningStandardDetail mastery={mastery} />
              </div>

              {/* ── Right column ──────────────────────────────────────────── */}
              <ReportSidebar
                student={student}
                teacherNotes={teacherNotes}
                onTeacherNotesChange={handleNotesChange}
                approvedBy={approval === "approved" ? (report?.approvedBy ?? "") : approvedBy}
                onApprovedByChange={setApprovedBy}
                approval={approval}
                hasReport={Boolean(report)}
                checksAvailable={Boolean(content && report?.evidence)}
                dirty={dirty}
                saving={saving}
                errorCount={errorCount}
                warningCount={checks.length - errorCount}
                message={message}
                onSave={handleSave}
                onApprove={handleApprove}
                telegramSending={telegramSending}
                telegramSent={telegramSent}
                onResendTelegram={handleResendTelegram}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
