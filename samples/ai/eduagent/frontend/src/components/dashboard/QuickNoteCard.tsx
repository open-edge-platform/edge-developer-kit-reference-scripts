// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useState } from "react"
import { NotebookPen } from "lucide-react"
import { addObservation, loadStudents, type Student } from "../../lib/studentStorage"
import { localDateStr } from "../attendance/helpers"

export default function QuickNoteCard() {
  const [students, setStudents] = useState<Student[]>([])
  const [noteStudent, setNoteStudent] = useState("")
  const [note, setNote] = useState("")
  const [flash, setFlash] = useState("")

  useEffect(() => {
    loadStudents().then((s) => setStudents([...s].sort((a, b) => a.fullName.localeCompare(b.fullName))))
  }, [])

  const saveNote = async () => {
    if (!noteStudent || !note.trim()) return
    try {
      await addObservation(noteStudent, localDateStr(new Date()), note.trim())
      setNote("")
      setFlash("Note saved to the student's profile.")
    } catch {
      setFlash("Could not save the note.")
    }
    setTimeout(() => setFlash(""), 3000)
  }

  return (
    <section className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm flex flex-col">
      <header className="px-4 py-3 border-b border-[#eaeef2] flex items-center gap-2">
        <NotebookPen size={16} className="text-[#00236f]" />
        <h3 className="text-sm font-bold text-[#171c1f] flex-1">Quick note</h3>
      </header>
      <div className="p-4 flex flex-col gap-2">
        <select
          value={noteStudent}
          onChange={(e) => setNoteStudent(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#c5c5d3] text-sm bg-white"
        >
          <option value="">Choose a student…</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.fullName}
            </option>
          ))}
        </select>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="What did you notice? e.g. helped a classmate with fractions"
          className="px-3 py-2 rounded-lg border border-[#c5c5d3] text-sm resize-none"
        />
        <div className="flex items-center gap-2">
          <button
            onClick={saveNote}
            disabled={!noteStudent || !note.trim()}
            className="px-3 py-1.5 rounded-lg bg-[#00236f] text-white text-xs font-semibold hover:bg-[#1e3a8a] disabled:opacity-50"
          >
            Save note
          </button>
          {flash && <span className="text-xs text-[#00236f]">{flash}</span>}
        </div>
      </div>
    </section>
  )
}
