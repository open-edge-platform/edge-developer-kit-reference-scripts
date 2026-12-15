// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import React, { useEffect, useState } from "react"
import { v4 as uuidv4 } from "uuid"
import {
  Plus,
  Trash2,
  ArrowRight,
  GripVertical,
  Save,
  FolderOpen,
} from "lucide-react"
import type { DataEntry } from "../../lib/ai-exam-marking/types"
import { useSubjects } from "../../lib/useSubjects"

interface StoredScheme {
  id: string
  name: string
  subject: string
  entries: Omit<DataEntry, "id">[]
}

interface MarkingSchemeTabProps {
  dataEntries: DataEntry[]
  setDataEntries: React.Dispatch<React.SetStateAction<DataEntry[]>>
  onNext: () => void
}

export function MarkingSchemeTab({
  dataEntries,
  setDataEntries,
  onNext,
}: MarkingSchemeTabProps) {
  const { subjects } = useSubjects()
  const [qNumber, setQNumber] = useState("")
  const [qQuestion, setQQuestion] = useState("")
  const [qMarks, setQMarks] = useState("")
  const [qScheme, setQScheme] = useState("")
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [schemes, setSchemes] = useState<StoredScheme[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [schemeName, setSchemeName] = useState("")
  const [schemeSubject, setSchemeSubject] = useState("")
  const [saving, setSaving] = useState(false)
  const [schemeError, setSchemeError] = useState("")

  useEffect(() => {
    fetch("/api/marking-schemes")
      .then((r) => r.json())
      .then((data: StoredScheme[]) => setSchemes(data))
      .catch(() => setSchemeError("Could not load saved schemes"))
  }, [])

  const addEntry = () => {
    if (!qNumber || !qQuestion || !qMarks || !qScheme) return
    setDataEntries((prev) => [
      ...prev,
      {
        id: uuidv4(),
        number: parseInt(qNumber),
        question: qQuestion,
        marks: parseInt(qMarks),
        scheme: qScheme,
      },
    ])
    setQNumber("")
    setQQuestion("")
    setQMarks("")
    setQScheme("")
  }

  const removeEntry = (id: string) =>
    setDataEntries((p) => p.filter((e) => e.id !== id))

  const loadScheme = (id: string) => {
    setSelectedId(id)
    setSchemeError("")
    const scheme = schemes.find((s) => s.id === id)
    if (!scheme) return
    setDataEntries(scheme.entries.map((e) => ({ ...e, id: uuidv4() })))
    setSchemeName(scheme.name)
    setSchemeSubject(scheme.subject)
  }

  const saveScheme = async (asNew: boolean) => {
    if (!schemeName.trim() || dataEntries.length === 0) return
    setSaving(true)
    setSchemeError("")
    try {
      const res = await fetch("/api/marking-schemes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: asNew ? undefined : selectedId || undefined,
          name: schemeName,
          subject: schemeSubject,
          entries: dataEntries.map(({ id: _id, ...rest }) => rest),
        }),
      })
      if (!res.ok) throw new Error()
      const saved = (await res.json()) as StoredScheme
      setSchemes((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)])
      setSelectedId(saved.id)
    } catch {
      setSchemeError("Could not save scheme")
    } finally {
      setSaving(false)
    }
  }

  const deleteScheme = async () => {
    const scheme = schemes.find((s) => s.id === selectedId)
    if (!scheme || !window.confirm(`Delete saved scheme "${scheme.name}"?`)) return
    await fetch(`/api/marking-schemes/${scheme.id}`, { method: "DELETE" }).catch(() => {})
    setSchemes((prev) => prev.filter((s) => s.id !== scheme.id))
    setSelectedId("")
  }

  const inputCls =
    "w-full border border-[#eaeef2] rounded-lg px-3 py-2 text-sm text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5]"

  return (
    <div className="space-y-4">
      <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
        <div className="flex items-center gap-2 mb-3">
          <FolderOpen size={14} className="text-[#4f5bd5]" />
          <h3 className="font-semibold text-[#171c1f] text-base">
            Saved Marking Schemes
          </h3>
        </div>
        <div className="flex gap-2">
          <select
            value={selectedId}
            onChange={(e) => loadScheme(e.target.value)}
            className={inputCls}
          >
            <option value="">
              {schemes.length ? "Select a saved scheme…" : "No saved schemes yet"}
            </option>
            {schemes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.subject ? `${s.subject} — ${s.name}` : s.name} ({s.entries.length} Q)
              </option>
            ))}
          </select>
          <button
            onClick={deleteScheme}
            disabled={!selectedId}
            title="Delete saved scheme"
            className="px-3 rounded-lg bg-[#f5f5fa] text-[#94a3b8] hover:text-red-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 size={14} />
          </button>
        </div>
        {dataEntries.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 mt-3">
            <input
              type="text"
              value={schemeName}
              onChange={(e) => setSchemeName(e.target.value)}
              placeholder="Paper name, e.g. Mid-Year Paper 1"
              className={inputCls}
            />
            <select
              value={schemeSubject}
              onChange={(e) => setSchemeSubject(e.target.value)}
              className={inputCls}
            >
              <option value="">Subject (optional)</option>
              {schemeSubject && !subjects.includes(schemeSubject) && (
                <option value={schemeSubject}>{schemeSubject}</option>
              )}
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              {selectedId && (
                <button
                  onClick={() => saveScheme(false)}
                  disabled={saving || !schemeName.trim()}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Save size={12} /> Update
                </button>
              )}
              <button
                onClick={() => saveScheme(true)}
                disabled={saving || !schemeName.trim()}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                  selectedId
                    ? "bg-[#f5f5fa] text-[#444651] hover:bg-[#eaeef2]"
                    : "bg-[#4f5bd5] text-white hover:bg-[#3d4bc4]"
                }`}
              >
                <Save size={12} /> {selectedId ? "Save as new" : "Save scheme"}
              </button>
            </div>
          </div>
        )}
        {schemeError && (
          <p className="text-xs text-red-500 mt-2">{schemeError}</p>
        )}
      </div>

      <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
        <div className="mb-4">
          <h3 className="font-semibold text-[#171c1f] text-base">
            Marking Scheme
          </h3>
          <p className="text-xs text-[#64748b] mt-0.5">
            Define questions with marks and marking scheme
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <div>
            <label className="block text-xs text-[#444651] mb-1">
              Question No.
            </label>
            <input
              type="number"
              value={qNumber}
              onChange={(e) => setQNumber(e.target.value)}
              placeholder="1"
              className="w-full border border-[#eaeef2] rounded-lg px-3 py-2 text-sm text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#444651] mb-1">
              Max Marks
            </label>
            <input
              type="number"
              value={qMarks}
              onChange={(e) => setQMarks(e.target.value)}
              placeholder="5"
              className="w-full border border-[#eaeef2] rounded-lg px-3 py-2 text-sm text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5]"
            />
          </div>
        </div>
        <div className="mb-3">
          <label className="block text-xs text-[#444651] mb-1">
            Question
          </label>
          <input
            type="text"
            value={qQuestion}
            onChange={(e) => setQQuestion(e.target.value)}
            placeholder="Enter the question text…"
            className="w-full border border-[#eaeef2] rounded-lg px-3 py-2 text-sm text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5]"
          />
        </div>
        <div className="mb-4">
          <label className="block text-xs text-[#444651] mb-1">
            Marking Scheme
          </label>
          <textarea
            value={qScheme}
            onChange={(e) => setQScheme(e.target.value)}
            placeholder="Enter the marking scheme…"
            rows={3}
            className="w-full border border-[#eaeef2] rounded-lg px-3 py-2 text-sm text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5] resize-none"
          />
        </div>
        <button
          onClick={addEntry}
          disabled={!qNumber || !qQuestion || !qMarks || !qScheme}
          className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus size={14} /> Add Question
        </button>
      </div>

      {dataEntries.length > 0 && (
        <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold text-[#171c1f]">
              {dataEntries.length} Question
              {dataEntries.length !== 1 ? "s" : ""}
            </h4>
            <button
              onClick={onNext}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[#171c1f] text-white hover:bg-[#2a2b3d] transition-colors"
            >
              Next: Bounding Box <ArrowRight size={12} />
            </button>
          </div>
          <div className="space-y-2">
            {dataEntries.map((entry, idx) => (
              <div
                key={entry.id}
                draggable
                onDragStart={() => setDraggedIndex(idx)}
                onDragOver={(e) => {
                  e.preventDefault()
                  if (draggedIndex === null || draggedIndex === idx) return
                  const next = [...dataEntries]
                  const [item] = next.splice(draggedIndex, 1)
                  next.splice(idx, 0, item!)
                  setDataEntries(next)
                  setDraggedIndex(idx)
                }}
                onDragEnd={() => setDraggedIndex(null)}
                className="flex items-start gap-2 p-3 rounded-lg bg-[#f5f5fa] group"
              >
                <GripVertical
                  size={14}
                  className="text-[#94a3b8] mt-0.5 cursor-grab shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#4f5bd5]">
                      Q{entry.number}
                    </span>
                    <span className="text-xs text-[#64748b] font-medium">
                      {entry.marks} mark{entry.marks !== 1 ? "s" : ""}
                    </span>
                  </div>
                  <p className="text-sm text-[#171c1f]">{entry.question}</p>
                  <p className="text-xs text-[#64748b] mt-1 whitespace-pre-wrap">
                    {entry.scheme}
                  </p>
                </div>
                <button
                  onClick={() => removeEntry(entry.id)}
                  className="text-[#94a3b8] hover:text-red-500 transition-colors shrink-0"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
