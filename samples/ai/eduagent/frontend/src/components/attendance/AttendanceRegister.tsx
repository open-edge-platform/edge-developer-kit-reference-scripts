// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, CheckCheck, Save } from "lucide-react"
import {
  loadAttendanceStore,
  loadStudents,
  saveAttendanceDay,
  type AttendanceRawStatus,
  type AttendanceRecord,
  type Student,
} from "../../lib/studentStorage"
import { formatDateFull, localDateStr } from "./helpers"

const STATUSES: { value: AttendanceRawStatus; short: string; cls: string }[] = [
  { value: "Present", short: "P", cls: "bg-[#2e7d32] text-white" },
  { value: "Late", short: "L", cls: "bg-[#f59e0b] text-white" },
  { value: "Late With Excuse", short: "LE", cls: "bg-[#fcd34d] text-[#78350f]" },
  { value: "Absence With Excuse", short: "AE", cls: "bg-[#64748b] text-white" },
  { value: "Absent", short: "A", cls: "bg-[#ba1a1a] text-white" },
]

const needsReason = (s: AttendanceRawStatus) => s === "Late With Excuse" || s === "Absence With Excuse"

export default function AttendanceRegister({ onBack }: { onBack: () => void }) {
  const [date, setDate] = useState(localDateStr())
  const [students, setStudents] = useState<Student[]>([])
  const [store, setStore] = useState<Record<string, AttendanceRecord[]>>({})
  const [entries, setEntries] = useState<Record<string, { status: AttendanceRawStatus; reason: string }>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [flash, setFlash] = useState("")

  useEffect(() => {
    Promise.all([loadStudents(), loadAttendanceStore()])
      .then(([s, a]) => {
        setStudents([...s].sort((x, y) => x.fullName.localeCompare(y.fullName)))
        setStore(a)
      })
      .finally(() => setLoading(false))
  }, [])

  // Load the saved register for the date, defaulting everyone to Present.
  useEffect(() => {
    const saved = new Map((store[date] ?? []).map((r) => [r.studentId, r]))
    setEntries(
      Object.fromEntries(
        students.map((s) => {
          const r = saved.get(s.id)
          return [s.id, { status: r?.status ?? "Present", reason: r?.excuseReason ?? "" }]
        }),
      ),
    )
    setDirty(false)
  }, [date, students, store])

  const alreadyTaken = (store[date]?.length ?? 0) > 0

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const e of Object.values(entries)) c[e.status] = (c[e.status] ?? 0) + 1
    return c
  }, [entries])

  const setEntry = (id: string, patch: Partial<{ status: AttendanceRawStatus; reason: string }>) => {
    setEntries((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
    setDirty(true)
  }

  const markAllPresent = () => {
    setEntries(Object.fromEntries(students.map((s) => [s.id, { status: "Present" as const, reason: "" }])))
    setDirty(true)
  }

  const handleSave = async () => {
    setSaving(true)
    setFlash("")
    try {
      const records: AttendanceRecord[] = students.map((s) => ({
        studentId: s.id,
        fullName: s.fullName,
        status: entries[s.id]?.status ?? "Present",
        excuseReason: needsReason(entries[s.id]?.status ?? "Present") ? (entries[s.id]?.reason ?? "") : "",
      }))
      await saveAttendanceDay(date, records)
      setStore((prev) => ({ ...prev, [date]: records }))
      setFlash(`Saved ${records.length} records for ${formatDateFull(date)}.`)
    } catch {
      setFlash("Could not save attendance — please try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-6 flex-1 flex flex-col gap-5 max-w-5xl mx-auto w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <button
            onClick={onBack}
            className="flex items-center gap-1 text-xs font-semibold text-[#00236f] hover:underline mb-2"
          >
            <ArrowLeft size={14} /> Back to attendance
          </button>
          <h2 className="text-2xl font-bold text-[#171c1f] mb-1">Take Attendance</h2>
          <p className="text-sm text-[#444651]">All students</p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={date}
            max={localDateStr()}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#c5c5d3] bg-white text-sm"
          />
          <button
            onClick={markAllPresent}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#c5c5d3] bg-white text-sm font-semibold text-[#00236f] hover:bg-[#f0f4f8]"
          >
            <CheckCheck size={16} /> All present
          </button>
          <button
            onClick={handleSave}
            disabled={saving || students.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00236f] text-white text-sm font-semibold hover:bg-[#1e3a8a] disabled:opacity-50"
          >
            <Save size={16} /> {saving ? "Saving…" : "Save register"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`px-2 py-1 rounded-full font-semibold ${alreadyTaken ? "bg-[#dcfce7] text-[#166534]" : "bg-[#fef3c7] text-[#92400e]"}`}
        >
          {alreadyTaken ? (dirty ? "Taken · unsaved changes" : "Already taken") : "Not taken yet"}
        </span>
        {STATUSES.map((s) => (
          <span key={s.value} className="px-2 py-1 rounded-full bg-[#eaeef2] text-[#444651]">
            {s.value}: <b>{counts[s.value] ?? 0}</b>
          </span>
        ))}
        {flash && <span className="text-[#00236f] font-semibold">{flash}</span>}
      </div>

      <div className="bg-white rounded-xl border border-[#c5c5d3] overflow-hidden">
        {loading ? (
          <p className="p-6 text-sm text-[#757682]">Loading students…</p>
        ) : students.length === 0 ? (
          <p className="p-6 text-sm text-[#757682]">
            No students in this class. Check that the class section matches the students&apos; class section.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-[#f6fafe] text-xs uppercase tracking-wider text-[#444651]">
              <tr>
                <th className="text-left px-4 py-2 w-10">#</th>
                <th className="text-left px-4 py-2">Student</th>
                <th className="text-left px-4 py-2">Status</th>
                <th className="text-left px-4 py-2">Reason</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s, i) => {
                const e = entries[s.id] ?? { status: "Present" as const, reason: "" }
                return (
                  <tr key={s.id} className="border-t border-[#eaeef2]">
                    <td className="px-4 py-2 text-[#757682]">{i + 1}</td>
                    <td className="px-4 py-2">
                      <p className="font-semibold text-[#171c1f]">{s.fullName}</p>
                      <p className="text-xs text-[#757682]">{s.id}</p>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex gap-1" role="radiogroup" aria-label={`Status for ${s.fullName}`}>
                        {STATUSES.map((opt) => (
                          <button
                            key={opt.value}
                            role="radio"
                            aria-checked={e.status === opt.value}
                            title={opt.value}
                            onClick={() => setEntry(s.id, { status: opt.value })}
                            className={`w-9 h-8 rounded text-xs font-bold transition-colors ${
                              e.status === opt.value ? opt.cls : "bg-[#eaeef2] text-[#505f76] hover:bg-[#dfe3e7]"
                            }`}
                          >
                            {opt.short}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      {needsReason(e.status) && (
                        <input
                          value={e.reason}
                          placeholder="e.g. MC, school event"
                          onChange={(ev) => setEntry(s.id, { reason: ev.target.value })}
                          className="w-full px-2 py-1 rounded border border-[#c5c5d3] text-sm"
                        />
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
