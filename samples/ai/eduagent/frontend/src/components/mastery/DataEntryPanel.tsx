// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState } from "react"
import type { CurriculumStandard } from "../../lib/studentStorage"
import ClassAssessmentGrid from "./ClassAssessmentGrid"
import StandardEntryGrid from "./StandardEntryGrid"

type Mode = "levels" | "standards"

const MODES: [Mode, string][] = [
  ["levels", "Overall Performance"],
  ["standards", "Subject Mastery"],
]

export default function DataEntryPanel({
  standards,
  onSaved,
  onStandardsSaved,
}: {
  standards: CurriculumStandard[]
  onSaved: () => void
  onStandardsSaved: () => void | Promise<void>
}) {
  const [mode, setMode] = useState<Mode>("levels")
  // Shared so switching modes keeps the same subject and term
  const [subject, setSubject] = useState("")
  const [term, setTerm] = useState("Term 1")

  const shared = {
    subject,
    onSubjectChange: setSubject,
    term,
    onTermChange: setTerm,
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center bg-[#eaeef2] rounded-lg p-1 gap-1 self-start">
        {MODES.map(([m, label]) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              mode === m
                ? "bg-white text-[#00236f] shadow-sm"
                : "text-[#505f76] hover:text-[#171c1f]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "levels" ? (
        <ClassAssessmentGrid {...shared} onSaved={onSaved} />
      ) : (
        <StandardEntryGrid
          {...shared}
          standards={standards}
          onSaved={onSaved}
          onStandardsSaved={onStandardsSaved}
        />
      )}
    </div>
  )
}
