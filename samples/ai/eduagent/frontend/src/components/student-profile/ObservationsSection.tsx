// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState } from "react"
import { MoreHorizontal, NotebookPen, Plus } from "lucide-react"
import { addObservation, deleteObservation, type Observation } from "../../lib/studentStorage"

export default function ObservationsSection({
  studentId,
  observations,
  onObservationsChange,
}: {
  studentId: string
  observations: Observation[]
  onObservationsChange: (obs: Observation[]) => void
}) {
  const [showObservationForm, setShowObservationForm] = useState(false)
  const [newNote, setNewNote] = useState("")

  const saveObservation = async () => {
    if (!newNote.trim()) return
    const date = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
    const obs = await addObservation(studentId, date, newNote.trim())
    onObservationsChange([obs, ...observations])
    setNewNote("")
    setShowObservationForm(false)
  }

  return (
    <section className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-[#c5c5d3] bg-[#f0f4f8] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <NotebookPen size={16} className="text-[#00236f]" />
          <div>
            <h3 className="text-sm font-semibold text-[#00236f]">
              Teacher Observations
            </h3>
            <p className="text-xs text-[#444651]">
              Qualitative notes &amp; remarks
            </p>
          </div>
        </div>
        <button
          className="text-[#00236f] hover:bg-[#dfe3e7] p-1.5 rounded-lg transition-colors"
          onClick={() => setShowObservationForm((v) => !v)}
          title="Add observation"
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="p-6 space-y-4">
        {showObservationForm && (
          <div className="border border-[#c5c5d3] rounded-lg p-4 bg-[#f0f4f8] space-y-3">
            <textarea
              className="w-full border border-[#757682] rounded-lg px-3 py-2 text-sm bg-white focus:ring-2 focus:ring-[#00236f] focus:outline-none resize-none"
              rows={3}
              placeholder="Add a new observation..."
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button
                className="px-3 py-1.5 text-xs font-semibold border border-[#c5c5d3] rounded-lg hover:bg-[#dfe3e7] transition-colors"
                onClick={() => {
                  setShowObservationForm(false)
                  setNewNote("")
                }}
              >
                Cancel
              </button>
              <button
                className="px-3 py-1.5 text-xs font-semibold bg-[#00236f] text-white rounded-lg hover:opacity-90 transition-opacity"
                onClick={saveObservation}
              >
                Save Note
              </button>
            </div>
          </div>
        )}
        {observations.length > 0 ? (
          <div className="space-y-3">
            {observations.map((obs, i) => (
              <div key={i} className="pl-4 py-1 border-l-2 border-[#00236f]">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-xs font-semibold text-[#444651] tracking-wider">
                    {obs.date}
                  </span>
                  <button
                    className="text-[#757682] hover:text-[#ba1a1a] transition-colors"
                    onClick={() => {
                      const updated = observations.filter((_, j) => j !== i)
                      onObservationsChange(updated)
                      deleteObservation(studentId, obs.id).catch(() => {})
                    }}
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </div>
                <p className="text-xs text-[#444651]">{obs.note}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[#757682]">
            No observations yet. Click + to add one.
          </p>
        )}
      </div>
    </section>
  )
}
