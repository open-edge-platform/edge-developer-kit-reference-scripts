// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, Save } from "lucide-react"
import {
  loadMasteryAssessments,
  loadStandardRecords,
  loadStudents,
  saveStandardRecords,
  standardsForSubject,
  type CurriculumStandard,
  type MasteryAssessment,
  type StandardRecord,
  type Student,
} from "../../lib/studentStorage"
import { EntryCard, LEVELS, levelColorCls, levelNum, sameTerm } from "./entryUi"
import StandardsEditor from "./StandardsEditor"

interface Props {
  /** Every configured standard (all subjects); the grid narrows it to the selected subject */
  standards: CurriculumStandard[]
  subject: string
  onSubjectChange: (v: string) => void
  term: string
  onTermChange: (v: string) => void
  onSaved: () => void
  onStandardsSaved: () => void | Promise<void>
}

export default function StandardEntryGrid({
  standards: allStandards,
  subject,
  onSubjectChange,
  term,
  onTermChange,
  onSaved,
  onStandardsSaved,
}: Props) {
  const standards = useMemo(() => standardsForSubject(allStandards, subject), [allStandards, subject])
  const hasOwnStandards = allStandards.some((s) => s.subject && s.subject === subject)
  const isCustom = allStandards.some((s) => s.subject === subject && s.source === "custom")
  const [editing, setEditing] = useState(false)
  const [students, setStudents] = useState<Student[]>([])
  const [allRecords, setAllRecords] = useState<StandardRecord[]>([])
  const [assessments, setAssessments] = useState<MasteryAssessment[]>([])
  const [studentId, setStudentId] = useState("")
  const [quickSetLevel, setQuickSetLevel] = useState("L3")
  const [achieved, setAchieved] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState("")

  useEffect(() => {
    Promise.all([loadStudents(), loadStandardRecords(), loadMasteryAssessments()]).then(
      ([s, r, a]) => {
        setStudents([...s].sort((x, y) => x.fullName.localeCompare(y.fullName)))
        setAllRecords(r)
        setAssessments(a)
      },
    )
  }, [])

  const overallLevel = useMemo(
    () =>
      assessments.find(
        (a) => a.studentId === studentId && a.subject === subject && sameTerm(a, term),
      )?.overallLevel ?? "",
    [assessments, studentId, subject, term],
  )

  const fillFromLevel = (level: string) => {
    setQuickSetLevel(level)
    const n = levelNum(level)
    setAchieved(
      Object.fromEntries(standards.map((std) => [std.standardCode, levelNum(std.level) <= n])),
    )
  }

  // Pre-populate checkboxes when student + subject + term changes
  useEffect(() => {
    if (!studentId || !subject || standards.length === 0) return
    const recs = allRecords.filter(
      (r) => r.studentId === studentId && r.subject === subject && sameTerm(r, term),
    )
    if (recs.length > 0) {
      setAchieved(Object.fromEntries(recs.map((r) => [r.standardCode, r.status === "Achieved"])))
    } else {
      // Start from the student's overall performance level so both views agree
      fillFromLevel(overallLevel || "L3")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, subject, term, allRecords, standards, overallLevel])

  const recorded = useMemo(
    () =>
      new Set(
        allRecords
          .filter((r) => r.subject === subject && sameTerm(r, term))
          .map((r) => r.studentId),
      ),
    [allRecords, subject, term],
  )

  const canSave = Boolean(studentId && subject.trim())
  const achievedCount = standards.filter((std) => achieved[std.standardCode]).length

  const handleSave = async () => {
    const student = students.find((s) => s.id === studentId)
    if (!canSave || !student) return
    const subj = subject.trim()
    setSaving(true)
    setFlash("")
    try {
      // Overall level / exam grade live in mastery-assessments (separate collection)
      const newRecs: StandardRecord[] = standards.map((std) => ({
        studentId: student.id,
        fullName: student.fullName,
        subject: subj,
        term,
        examGrade: "",
        achievedLevel: "",
        standardCode: std.standardCode,
        description: std.description,
        status: achieved[std.standardCode] ? "Achieved" : "Not Achieved",
      }))
      const kept = allRecords.filter(
        (r) => !(r.studentId === student.id && r.subject === subj && sameTerm(r, term)),
      )
      const updated = [...kept, ...newRecs]
      await saveStandardRecords(updated)
      setAllRecords(updated)
      setFlash(`Saved standards for ${student.fullName}.`)
      onSaved()
    } catch {
      setFlash("Could not save — please try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <EntryCard
      title="Subject Mastery (Standards)"
      badge="Teacher Reference Only"
      description={
        <>
          Measure how well a student knows <strong>this subject</strong> by ticking the curriculum
          standards they have mastered — the highest level reached shows how far they have
          progressed. This is separate from, and does <strong>not</strong> affect, the student&apos;s
          overall mastery level — set that under Overall Performance. Saved ticks decide the
          standards counted as mastered in the Mastery Analysis.
        </>
      }
      subject={subject}
      onSubjectChange={onSubjectChange}
      term={term}
      onTermChange={onTermChange}
      flash={flash}
      controls={
        <>
          <label className="flex flex-col gap-1 text-xs font-semibold text-[#444651]">
            Student
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#c5c5d3] text-sm text-[#171c1f] bg-white focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] outline-none min-w-56"
            >
              <option value="">— Select student —</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {recorded.has(s.id) ? "✓ " : ""}
                  {s.fullName} ({s.id})
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => setEditing((v) => !v)}
            disabled={!subject}
            className="px-3 py-2 rounded-lg border border-[#c5c5d3] bg-white text-xs font-semibold text-[#00236f] hover:bg-[#f0f4ff] disabled:opacity-50"
          >
            {editing ? "Back to entry" : "Edit standards"}
          </button>
          {/* Full-width, last in order: forces these onto their own row below the other controls */}
          <div className="order-last basis-full flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1 text-xs font-semibold text-[#444651]">
              Quick-fill up to
              <div className="flex gap-1">
                {LEVELS.map((lv) => (
                  <button
                    key={lv}
                    onClick={() => fillFromLevel(lv)}
                    disabled={!studentId}
                    className={`w-10 h-9 rounded text-xs font-bold transition-colors disabled:opacity-50 ${
                      quickSetLevel === lv
                        ? levelColorCls(lv)
                        : "bg-[#eaeef2] text-[#505f76] hover:bg-[#dfe3e7]"
                    }`}
                  >
                    {lv}
                  </button>
                ))}
              </div>
            </div>
            {studentId && (
              <div className="flex flex-col gap-1 text-xs font-semibold text-[#444651]">
                Overall performance level
                <span
                  className={`inline-flex items-center justify-center w-10 h-9 rounded text-xs font-bold ${
                    overallLevel ? levelColorCls(overallLevel) : "bg-[#eaeef2] text-[#757682]"
                  }`}
                >
                  {overallLevel || "—"}
                </span>
              </div>
            )}
          </div>
        </>
      }
      actions={
        editing ? null : (
          <>
            <button
              onClick={handleSave}
              disabled={saving || !canSave}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00236f] text-white text-sm font-semibold hover:bg-[#1e3a8a] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Save size={16} /> {saving ? "Saving…" : "Save standards"}
            </button>
          </>
        )
      }
    >
      {editing ? (
        <StandardsEditor
          key={subject}
          subject={subject}
          initial={standards}
          hasOwn={hasOwnStandards}
          isCustom={isCustom}
          onCancel={() => setEditing(false)}
          onSaved={async () => {
            await onStandardsSaved()
            setEditing(false)
            setFlash(`Saved standards list for ${subject}.`)
          }}
        />
      ) : !studentId ? (
        <p className="p-6 text-sm text-[#757682]">Select a student to record standards.</p>
      ) : standards.length === 0 ? (
        <p className="p-6 text-sm text-[#757682]">
          No standards defined for this subject yet — use “Edit standards” to add some.
        </p>
      ) : (
        <table className="w-full text-sm mt-3">
          <thead className="bg-[#f6fafe] text-xs uppercase tracking-wider text-[#444651]">
            <tr>
              <th className="text-left px-4 py-2">Code</th>
              <th className="text-left px-4 py-2">Description</th>
              <th className="text-left px-4 py-2">Req. level</th>
              <th className="text-left px-4 py-2">Achieved</th>
            </tr>
          </thead>
          <tbody>
            {standards.map((std) => {
              const done = Boolean(achieved[std.standardCode])
              return (
                <tr
                  key={std.standardCode}
                  className="border-t border-[#eaeef2] cursor-pointer hover:bg-[#f6fafe]"
                  onClick={() => setAchieved((prev) => ({ ...prev, [std.standardCode]: !done }))}
                >
                  <td className="px-4 py-2 font-mono text-xs text-[#505f76]">{std.standardCode}</td>
                  <td className="px-4 py-2 text-[#171c1f]">{std.description}</td>
                  <td className="px-4 py-2">
                    <span
                      className={`inline-flex items-center justify-center w-10 h-6 rounded text-xs font-bold ${levelColorCls(std.level)}`}
                    >
                      {std.level}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <div
                      className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                        done ? "bg-[#00236f] border-[#00236f]" : "border-[#c5c5d3] bg-white"
                      }`}
                    >
                      {done && <Check size={11} className="text-white" />}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </EntryCard>
  )
}
