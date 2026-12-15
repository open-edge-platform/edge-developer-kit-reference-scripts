// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useMemo, useState } from "react"
import writeExcelFile from "write-excel-file/browser"
import { Download, Save } from "lucide-react"
import {
  loadMasteryAssessments,
  loadStandardRecords,
  loadStudents,
  saveMasteryAssessments,
  type MasteryAssessment,
  type Student,
} from "../../lib/studentStorage"
import { EntryCard, LEVELS, levelColorCls, sameTerm } from "./entryUi"

const EXAM_GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D", "E"]

type Row = { level: string; exam: string }

interface Props {
  subject: string
  onSubjectChange: (v: string) => void
  term: string
  onTermChange: (v: string) => void
  onSaved: () => void
}

export default function ClassAssessmentGrid({
  subject,
  onSubjectChange,
  term,
  onTermChange,
  onSaved,
}: Props) {
  const [students, setStudents] = useState<Student[]>([])
  const [assessments, setAssessments] = useState<MasteryAssessment[]>([])
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState("")

  useEffect(() => {
    Promise.all([loadStudents(), loadMasteryAssessments()]).then(([s, a]) => {
      setStudents([...s].sort((x, y) => x.fullName.localeCompare(y.fullName)))
      setAssessments(a)
    })
  }, [])

  useEffect(() => {
    const saved = assessments.filter((a) => a.subject === subject && sameTerm(a, term))
    const byId = new Map(saved.map((a) => [a.studentId, a]))
    setRows(
      Object.fromEntries(
        students.map((s) => [
          s.id,
          { level: byId.get(s.id)?.overallLevel ?? "", exam: byId.get(s.id)?.examGrade ?? "" },
        ]),
      ),
    )
  }, [students, assessments, subject, term])

  const filled = useMemo(() => Object.values(rows).filter((r) => r.level).length, [rows])

  const setRow = (id: string, patch: Partial<Row>) =>
    setRows((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))

  const handleSave = async () => {
    const subj = subject.trim()
    if (!subj) return
    setSaving(true)
    setFlash("")
    try {
      const edited: MasteryAssessment[] = students
        .filter((s) => rows[s.id]?.level)
        .map((s) => ({
          studentId: s.id,
          fullName: s.fullName,
          subject: subj,
          term,
          examGrade: rows[s.id].exam,
          overallLevel: rows[s.id].level,
        }))
      const editedIds = new Set(students.map((s) => s.id))
      const kept = assessments.filter(
        (a) => !(editedIds.has(a.studentId) && a.subject === subj && sameTerm(a, term)),
      )
      const updated = [...kept, ...edited]
      await saveMasteryAssessments(updated)
      setAssessments(updated)
      setFlash(`Saved ${edited.length} overall performance levels.`)
      onSaved()
    } catch {
      setFlash("Could not save — please try again.")
    } finally {
      setSaving(false)
    }
  }

  const handleExport = async () => {
    const [all, standardRecords] = await Promise.all([
      loadMasteryAssessments(),
      loadStandardRecords(),
    ])

    const summaryRows = all.map((a) => ({
      "Student ID": a.studentId,
      "Full Name": a.fullName,
      Subject: a.subject,
      Term: a.term || "Term 1",
      "Exam Grade": a.examGrade,
      "Mastery Level (Overall)": a.overallLevel,
    }))
    const standardRows = standardRecords.map((r) => ({
      "Student ID": r.studentId,
      "Full Name": r.fullName,
      Subject: r.subject,
      Term: r.term || "Term 1",
      "Standard Code": r.standardCode,
      Description: r.description,
      "Standard Status": r.status,
    }))

    const toSheetData = (rows: Record<string, string>[]) => {
      const headers = Object.keys(rows[0] ?? {})
      return [headers, ...rows.map((row) => headers.map((header) => row[header]))]
    }
    const sheets = [{ data: toSheetData(summaryRows), sheet: "Mastery Records" }]
    if (standardRows.length > 0) {
      sheets.push({ data: toSheetData(standardRows), sheet: "Standard Reference" })
    }

    const blob = await writeExcelFile(sheets).toBlob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "mastery_data.xlsx"
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <EntryCard
      title="Overall Performance Level"
      description={
        <>
          Assign each student&apos;s overall mastery level — a holistic view of{" "}
          <strong>attendance, behavior &amp; academic performance</strong>, not knowledge of a
          single subject (use Subject Mastery for that). Entered twice a year (Term 1 &amp;
          Term 2) and exported to the external reporting tool.
        </>
      }
      subject={subject}
      onSubjectChange={onSubjectChange}
      term={term}
      onTermChange={onTermChange}
      flash={flash}
      actions={
        <>
          <span className="text-xs text-[#757682]">
            {filled}/{students.length} rated
          </span>
          <button
            onClick={handleExport}
            disabled={assessments.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#166534] text-white text-sm font-semibold hover:bg-[#15803d] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Download size={16} /> Export Excel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !subject.trim() || students.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00236f] text-white text-sm font-semibold hover:bg-[#1e3a8a] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Save size={16} /> {saving ? "Saving…" : "Save class"}
          </button>
        </>
      }
    >
      {students.length === 0 ? (
        <p className="p-6 text-sm text-[#757682]">No students in this class.</p>
      ) : (
        <table className="w-full text-sm mt-3">
          <thead className="bg-[#f6fafe] text-xs uppercase tracking-wider text-[#444651]">
            <tr>
              <th className="text-left px-4 py-2">Student</th>
              <th className="text-left px-4 py-2">Overall performance level</th>
              <th className="text-left px-4 py-2">Exam grade</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => {
              const r = rows[s.id] ?? { level: "", exam: "" }
              return (
                <tr key={s.id} className="border-t border-[#eaeef2]">
                  <td className="px-4 py-2">
                    <p className="font-semibold text-[#171c1f]">{s.fullName}</p>
                    <p className="text-xs text-[#757682]">{s.id}</p>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-1">
                      {LEVELS.map((lv) => (
                        <button
                          key={lv}
                          onClick={() => setRow(s.id, { level: r.level === lv ? "" : lv })}
                          className={`w-10 h-8 rounded text-xs font-bold transition-colors ${
                            r.level === lv
                              ? levelColorCls(lv)
                              : "bg-[#eaeef2] text-[#505f76] hover:bg-[#dfe3e7]"
                          }`}
                        >
                          {lv}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <select
                      value={r.exam}
                      onChange={(e) => setRow(s.id, { exam: e.target.value })}
                      className="px-2 py-1 rounded-lg border border-[#c5c5d3] text-sm text-[#171c1f] bg-white focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] outline-none"
                    >
                      <option value="">—</option>
                      {EXAM_GRADES.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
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
