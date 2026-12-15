// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect } from "react"
import {
  Percent,
  CalendarX2,
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
} from "lucide-react"
import {
  loadAttendanceStore,
  saveAttendanceDay,
  type AttendanceRecord,
  type AttendanceStore,
} from "../lib/studentStorage"
import { sanitizeInsightText } from "../lib/insightText"

import AttendanceTrendChart from "./attendance/AttendanceTrendChart"
import ClassInsightPanel from "./attendance/ClassInsightPanel"
import DaySelector from "./attendance/DaySelector"
import EditRecordDialog from "./attendance/EditRecordDialog"
import {
  getMonthKey,
  formatMonthLabel,
  toDisplayStatus,
  type FilterOption,
} from "./attendance/helpers"
import KpiCard from "./attendance/KpiCard"
import RecordsTable from "./attendance/RecordsTable"

export default function AttendanceView({ onTakeAttendance }: { onTakeAttendance?: () => void }) {
  const [store, setStore] = useState<AttendanceStore>({})
  const [monthKey, setMonthKey] = useState(getMonthKey(new Date()))
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [activeFilter, setActiveFilter] = useState<FilterOption>("All")
  const [searchQuery, setSearchQuery] = useState("")
  const [classInsight, setClassInsight] = useState<string | null>(null)
  const [insightLoading, setInsightLoading] = useState(false)
  const [insightGeneratedAt, setInsightGeneratedAt] = useState<string | null>(
    null,
  )
  const [insightOpen, setInsightOpen] = useState(true)
  const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(
    null,
  )

  const saveEditedRecord = async (updated: AttendanceRecord) => {
    if (!selectedDate) return
    await saveAttendanceDay(selectedDate, [updated])
    setStore((prev) => ({
      ...prev,
      [selectedDate]: (prev[selectedDate] ?? []).map((r) =>
        r.studentId === updated.studentId ? updated : r,
      ),
    }))
  }

  const cleanInsight = (insight: string | null) =>
    insight ? sanitizeInsightText(insight) : null

  const generateClassInsight = async () => {
    setInsightLoading(true)
    try {
      const res = await fetch("/api/insights/attendance", { method: "POST" })
      const data = (await res.json()) as {
        insight: string
        generatedAt: string
      }
      setClassInsight(cleanInsight(data.insight))
      setInsightGeneratedAt(data.generatedAt)
    } catch {
      setClassInsight(null)
    } finally {
      setInsightLoading(false)
    }
  }

  useEffect(() => {
    ;(async () => {
      const s = await loadAttendanceStore()
      setStore(s)
      const currentMonthKey = getMonthKey(new Date())
      const days = Object.keys(s)
        .filter((d) => d.startsWith(currentMonthKey))
        .sort()
      if (days.length > 0) setSelectedDate(days[days.length - 1])
      // Load or generate class insight when data is available
      if (Object.keys(s).length > 0) {
        try {
          const res = await fetch("/api/insights/attendance")
          const data = (await res.json()) as {
            insight: string | null
            generatedAt: string | null
          }
          if (data.insight) {
            setClassInsight(cleanInsight(data.insight))
            setInsightGeneratedAt(data.generatedAt)
          } else {
            await generateClassInsight()
          }
        } catch {
          /* non-critical */
        }
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Days in selected month that have data
  const uploadedDays = Object.keys(store)
    .filter((d) => d.startsWith(monthKey))
    .sort()

  const dayRecords = selectedDate ? (store[selectedDate] ?? []) : []

  // ─── KPI (whole month) ───────────────────────────────────────────────────

  const allMonthRecords = uploadedDays.flatMap((d) => store[d] ?? [])

  const attendedCount = allMonthRecords.filter(
    (r) =>
      r.status === "Present" ||
      r.status === "Late" ||
      r.status === "Late With Excuse",
  ).length

  const absentCount = allMonthRecords.filter(
    (r) => r.status === "Absent" || r.status === "Absence With Excuse",
  ).length

  const attendanceRate =
    allMonthRecords.length > 0
      ? Math.round((attendedCount / allMonthRecords.length) * 100)
      : null

  const studentDayMap: Record<string, { attended: number; total: number }> = {}
  uploadedDays.forEach((day) => {
    ;(store[day] ?? []).forEach((r) => {
      if (!studentDayMap[r.studentId])
        studentDayMap[r.studentId] = { attended: 0, total: 0 }
      studentDayMap[r.studentId].total++
      if (
        r.status === "Present" ||
        r.status === "Late" ||
        r.status === "Late With Excuse"
      )
        studentDayMap[r.studentId].attended++
    })
  })
  const atRiskCount = Object.values(studentDayMap).filter(
    ({ attended, total }) => total > 0 && attended / total < 0.85,
  ).length

  // ─── Chart data ──────────────────────────────────────────────────────────

  const chartData = uploadedDays.map((day) => {
    const records = store[day] ?? []
    const attended = records.filter(
      (r) =>
        r.status === "Present" ||
        r.status === "Late" ||
        r.status === "Late With Excuse",
    ).length
    return {
      day,
      rate: records.length > 0 ? (attended / records.length) * 100 : 0,
    }
  })

  // ─── Table filtering ─────────────────────────────────────────────────────

  const filteredRecords = dayRecords
    .filter((r) => {
      const ds = toDisplayStatus(r.status)
      return activeFilter === "All" || ds === activeFilter
    })
    .filter(
      (r) =>
        r.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.studentId.toLowerCase().includes(searchQuery.toLowerCase()),
    )

  // ─── Month navigation ────────────────────────────────────────────────────

  const shiftMonth = (delta: number) => {
    const [y, m] = monthKey.split("-").map(Number)
    const newKey = getMonthKey(new Date(y, m - 1 + delta))
    setMonthKey(newKey)
    const days = Object.keys(store)
      .filter((d) => d.startsWith(newKey))
      .sort()
    setSelectedDate(days.length > 0 ? days[days.length - 1] : null)
    setActiveFilter("All")
    setSearchQuery("")
  }

  // ─── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="p-6 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#171c1f] mb-1">
            Attendance Management
          </h2>
          <p className="text-base text-[#444651]">
            Monthly overview — take the daily register here or upload CSV records from the Data Hub.
          </p>
        </div>
        {onTakeAttendance && (
          <button
            onClick={onTakeAttendance}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#00236f] text-white text-sm font-semibold hover:bg-[#1e3a8a] shadow-sm"
          >
            <ClipboardCheck size={16} /> Take attendance
          </button>
        )}
        {/* Month selector */}
        <div className="flex items-center gap-1 bg-white border border-[#c5c5d3] rounded-lg px-3 py-2 shadow-sm">
          <button
            onClick={() => shiftMonth(-1)}
            className="p-1 hover:text-[#00236f] transition-colors"
          >
            <ChevronLeft size={18} />
          </button>
          <CalendarDays size={16} className="text-[#757682]" />
          <span className="text-xs font-semibold tracking-wide text-[#171c1f] min-w-[128px] text-center">
            {formatMonthLabel(monthKey)}
          </span>
          <button
            onClick={() => shiftMonth(1)}
            className="p-1 hover:text-[#00236f] transition-colors"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard
          label="Attendance Rate"
          icon={Percent}
          iconColor="text-[#00236f]"
          value={attendanceRate !== null ? `${attendanceRate}%` : "—"}
          sub="This Month"
        />
        <KpiCard
          label="Total Absences"
          icon={CalendarX2}
          iconColor="text-[#ba1a1a]"
          value={allMonthRecords.length > 0 ? absentCount : "—"}
          sub="This Month"
        />
        <KpiCard
          label="Students < 85%"
          icon={AlertTriangle}
          iconColor="text-[#9a3412]"
          value={uploadedDays.length > 0 ? atRiskCount : "—"}
          valueColor={atRiskCount > 0 ? "text-[#ba1a1a]" : "text-[#171c1f]"}
          sub="Needs Review"
        />
      </div>

      {/* AI Attendance Insight */}
      <ClassInsightPanel
        insight={classInsight}
        loading={insightLoading}
        generatedAt={insightGeneratedAt}
        open={insightOpen}
        onToggleOpen={() => setInsightOpen((v) => !v)}
        onRegenerate={generateClassInsight}
      />

      {/* Day selector or empty state */}
      <DaySelector
        uploadedDays={uploadedDays}
        selectedDate={selectedDate}
        monthLabel={formatMonthLabel(monthKey)}
        onSelectDay={(day) => {
          setSelectedDate(day)
          setActiveFilter("All")
          setSearchQuery("")
        }}
      />

      {/* Table + Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <RecordsTable
          activeFilter={activeFilter}
          onFilterChange={setActiveFilter}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedDate={selectedDate}
          dayRecords={dayRecords}
          filteredRecords={filteredRecords}
          onEditRecord={setEditingRecord}
        />

        <AttendanceTrendChart chartData={chartData} />
      </div>

      {editingRecord && selectedDate && (
        <EditRecordDialog
          record={editingRecord}
          dateStr={selectedDate}
          onSave={saveEditedRecord}
          onClose={() => setEditingRecord(null)}
        />
      )}
    </div>
  )
}
