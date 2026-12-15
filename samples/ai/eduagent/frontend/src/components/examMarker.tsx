// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect } from "react"
import type { DataEntry, SavedRecord } from "../lib/ai-exam-marking/types"
import type { Tab, GradingEntry } from "./exam-marker/types"
import { MarkingSchemeTab } from "./exam-marker/MarkingSchemeTab"
import { BoundingBoxTab } from "./exam-marker/BoundingBoxTab"
import { GradingTab } from "./exam-marker/GradingTab"
import { HistoryTab } from "./exam-marker/HistoryTab"
import { DashboardTab } from "./exam-marker/DashboardTab"

export default function ExamMarkerView() {
  const [activeTab, setActiveTab] = useState<Tab>("define")
  const [dataEntries, setDataEntries] = useState<DataEntry[]>([])
  const [records, setRecords] = useState<SavedRecord[]>([])
  const [recordsLoading, setRecordsLoading] = useState(true)
  const [gradingEntries, setGradingEntries] = useState<GradingEntry[]>([])

  useEffect(() => {
    fetch("/api/exam-records")
      .then((r) => r.json())
      .then((data: SavedRecord[]) => setRecords(data))
      .catch(() => {})
      .finally(() => setRecordsLoading(false))
  }, [])

  const tabs: { value: Tab; label: string }[] = [
    { value: "define", label: "Marking Scheme" },
    { value: "bbox", label: "Bounding Box Setup" },
    { value: "grading", label: "Grading" },
    { value: "history", label: "History" },
    { value: "dashboard", label: "Dashboard" },
  ]

  return (
    <div className="p-6 md:p-8 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div className="flex gap-1 bg-[#eaeef2] rounded-xl p-1 flex-wrap">
        {tabs.map((t) => (
          <button
            key={t.value}
            onClick={() => setActiveTab(t.value)}
            className={`flex-1 min-w-[100px] px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === t.value
                ? "bg-white text-[#171c1f] shadow-sm"
                : "text-[#444651] hover:text-[#171c1f]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === "define" && (
        <MarkingSchemeTab
          dataEntries={dataEntries}
          setDataEntries={setDataEntries}
          onNext={() => setActiveTab("bbox")}
        />
      )}

      {activeTab === "bbox" && (
        <BoundingBoxTab
          dataEntries={dataEntries}
          setDataEntries={setDataEntries}
          onNext={() => setActiveTab("grading")}
        />
      )}

      {activeTab === "grading" && (
        <GradingTab
          dataEntries={dataEntries}
          setRecords={setRecords}
          gradingEntries={gradingEntries}
          setGradingEntries={setGradingEntries}
        />
      )}

      {activeTab === "history" && (
        <HistoryTab
          records={records}
          setRecords={setRecords}
          recordsLoading={recordsLoading}
        />
      )}

      {activeTab === "dashboard" && (
        <DashboardTab records={records} />
      )}
    </div>
  )
}
