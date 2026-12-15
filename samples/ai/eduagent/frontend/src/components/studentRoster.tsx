// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect, useRef, ChangeEvent } from "react"
import {
  Search,
  Plus,
  Upload,
  CheckCircle2,
  AlertCircle,
} from "lucide-react"
import {
  loadStudents,
  bulkAddStudents,
  deleteStudent,
  parseCSV,
  loadAttendanceStore,
  loadAllWeeklyRatings,
  loadMasteryAssessments,
  type Student,
} from "../lib/studentStorage"
import FilterDropdown from "./student-roster/FilterDropdown"
import Pagination from "./student-roster/Pagination"
import StudentsTable from "./student-roster/StudentsTable"
import { EMPTY_FILTERS, type RosterFilters } from "./student-roster/types"

const PAGE_SIZE = 10

export default function StudentsView({
  onAddStudent,
  onOpenStudent,
  onEditStudent,
}: {
  onAddStudent: () => void
  onOpenStudent: (s: { id: string; name: string }) => void
  onEditStudent: (s: Student) => void
}) {
  const [students, setStudents] = useState<Student[]>([])
  const [attRates, setAttRates] = useState<Record<string, number | null>>({})
  const [behavAvgs, setBehavAvgs] = useState<Record<string, number | null>>({})
  const [masteryLevel, setMasteryLevel] = useState<Record<string, string | null>>({})
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedRows, setSelectedRows] = useState<string[]>([])
  const [currentPage, setCurrentPage] = useState(1)
  const [importBanner, setImportBanner] = useState<{
    type: "success" | "error"
    msg: string
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [filterOpen, setFilterOpen] = useState(false)
  const [filters, setFilters] = useState<RosterFilters>(EMPTY_FILTERS)

  // Reset to page 1 whenever filters or search change
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, filters])

  const refreshData = async () => {
    const loaded = await loadStudents()
    setStudents(loaded)

    // Attendance rates
    const store = await loadAttendanceStore()
    const allRecs = Object.values(store).flat()
    const rates: Record<string, number | null> = {}
    for (const s of loaded) {
      const recs = allRecs.filter((r) => r.studentId === s.id)
      if (recs.length === 0) {
        rates[s.id] = null
        continue
      }
      const attended = recs.filter(
        (r) =>
          r.status === "Present" ||
          r.status === "Late" ||
          r.status === "Late With Excuse",
      ).length
      rates[s.id] = Math.round((attended / recs.length) * 100)
    }
    setAttRates(rates)

    // Behavioral averages
    const behavAll = await loadAllWeeklyRatings()
    const avgs: Record<string, number | null> = {}
    for (const s of loaded) {
      const weeks = Object.values(behavAll)
        .map((w) => w[s.id])
        .filter(Boolean)
      if (weeks.length === 0) {
        avgs[s.id] = null
        continue
      }
      const n = weeks.length
      const pAvg = Math.round(
        weeks.reduce((acc, w) => acc + w.participation, 0) / n,
      )
      const cAvg = Math.round(
        weeks.reduce((acc, w) => acc + w.collaboration, 0) / n,
      )
      const dAvg = Math.round(
        weeks.reduce((acc, w) => acc + w.discipline, 0) / n,
      )
      const rAvg = Math.round(
        weeks.reduce((acc, w) => acc + w.responsibility, 0) / n,
      )
      avgs[s.id] = Math.round((pAvg + cAvg + dAvg + rAvg) / 4)
    }
    setBehavAvgs(avgs)

    // Overall mastery levels — highest level per student across assessments
    const assessments = await loadMasteryAssessments()
    const levels: Record<string, string | null> = {}
    for (const a of assessments) {
      const cur = levels[a.studentId]
      const curNum = cur ? parseInt(cur.replace(/\D/g, ""), 10) : 0
      const newNum = parseInt((a.overallLevel || "").replace(/\D/g, ""), 10)
      if (newNum > curNum) levels[a.studentId] = a.overallLevel
    }
    setMasteryLevel(levels)
  }

  useEffect(() => {
    refreshData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filteredStudents = students.filter((s) => {
    const q = searchQuery.toLowerCase()
    if (
      q &&
      !s.fullName.toLowerCase().includes(q) &&
      !s.id.toLowerCase().includes(q)
    )
      return false
    if (filters.gender && s.gender !== filters.gender) return false
    if (filters.attendance) {
      const rate = attRates[s.id] ?? null
      if (filters.attendance === "none" && rate !== null) return false
      if (filters.attendance === "high" && (rate === null || rate < 90))
        return false
      if (
        filters.attendance === "medium" &&
        (rate === null || rate < 75 || rate >= 90)
      )
        return false
      if (filters.attendance === "low" && (rate === null || rate >= 75))
        return false
    }
    if (filters.behavior) {
      const avg = behavAvgs[s.id] ?? null
      if (filters.behavior === "none" && avg !== null) return false
      if (filters.behavior === "4" && (avg === null || avg < 4)) return false
      if (filters.behavior === "3" && (avg === null || avg < 3 || avg >= 4))
        return false
      if (filters.behavior === "2" && (avg === null || avg < 2 || avg >= 3))
        return false
      if (filters.behavior === "1" && (avg === null || avg >= 2)) return false
    }
    if (filters.level) {
      const level = masteryLevel[s.id] ?? null
      if (filters.level === "none" && level !== null) return false
      if (filters.level !== "none") {
        if (!level) return false
        const num = parseInt(level.replace(/\D/g, ""), 10)
        if (filters.level === "l5" && num < 5) return false
        if (filters.level === "l4" && num !== 4) return false
        if (filters.level === "l3" && num !== 3) return false
        if (filters.level === "l12" && num > 2) return false
      }
    }
    return true
  })

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE))
  const safePage = Math.min(currentPage, totalPages)
  const pagedStudents = filteredStudents.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  )

  const toggleRow = (id: string) =>
    setSelectedRows((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id],
    )

  const toggleAll = () =>
    setSelectedRows(
      selectedRows.length === pagedStudents.length && pagedStudents.length > 0
        ? []
        : pagedStudents.map((s) => s.id),
    )

  const handleDeleteStudent = async (id: string) => {
    const name = students.find((s) => s.id === id)?.fullName ?? id
    if (!window.confirm(`Delete ${name}? This cannot be undone.`)) return
    try {
      await deleteStudent(id)
      await refreshData()
      setSelectedRows((prev) => prev.filter((r) => r !== id))
      setImportBanner({ type: "success", msg: `Deleted ${name}.` })
    } catch {
      setImportBanner({
        type: "error",
        msg: `Could not delete ${name}. Please try again.`,
      })
    }
    setTimeout(() => setImportBanner(null), 4000)
  }

  const handleImportCSV = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async (ev) => {
      const text = ev.target?.result as string
      const rows = parseCSV(text)
      if (rows.length === 0) {
        setImportBanner({
          type: "error",
          msg: "No valid rows found. Check that the CSV has the correct headers.",
        })
        setTimeout(() => setImportBanner(null), 5000)
        return
      }
      await bulkAddStudents(rows)
      await refreshData()
      setCurrentPage(1)
      setImportBanner({
        type: "success",
        msg: `Successfully imported ${rows.length} student${rows.length !== 1 ? "s" : ""}.`,
      })
      setTimeout(() => setImportBanner(null), 4000)
    }
    reader.readAsText(file)
    e.target.value = ""
  }

  return (
    <div className="p-6 md:p-8 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#171c1f] mb-1">
            Student Roster
          </h2>
          <p className="text-base text-[#444651]">
            Manage enrollments, view profiles, and update status.
          </p>
        </div>
        <button
          onClick={onAddStudent}
          className="flex items-center gap-2 px-4 py-2 border border-[#c5c5d3] rounded-lg text-[#444651] hover:bg-[#dfe3e7] transition-colors text-xs font-semibold shadow-sm"
        >
          <Plus size={18} />
          Add Student
        </button>
      </div>

      {importBanner && (
        <div
          className={`flex items-center gap-3 rounded-xl px-6 py-3 border text-sm font-semibold ${
            importBanner.type === "success"
              ? "bg-green-50 border-green-200 text-green-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          {importBanner.type === "success" ? (
            <CheckCircle2 size={20} />
          ) : (
            <AlertCircle size={20} />
          )}
          {importBanner.msg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#c5c5d3]/50 shadow-sm flex-1 flex flex-col">
        <div className="p-4 border-b border-[#c5c5d3]/30 flex flex-col sm:flex-row gap-2 justify-between items-center bg-[#f6fafe] rounded-t-xl">
          <div className="relative w-full sm:w-72">
            <Search
              size={18}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-[#757682]"
            />
            <input
              className="w-full pl-8 pr-2 py-2 rounded-lg border border-[#c5c5d3] bg-[#f6fafe] text-sm focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] transition-colors outline-none"
              placeholder="Search students by name or ID..."
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setCurrentPage(1)
              }}
            />
          </div>
          <div className="flex gap-2 w-full sm:w-auto flex-wrap">
            <FilterDropdown
              open={filterOpen}
              onOpenChange={setFilterOpen}
              filters={filters}
              onFiltersChange={setFilters}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={handleImportCSV}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-2 border border-[#c5c5d3] rounded-lg text-[#444651] hover:bg-[#dfe3e7] transition-colors text-xs font-semibold"
              title="Import students from a CSV file"
            >
              <Upload size={18} /> Import CSV
            </button>
          </div>
        </div>

        <StudentsTable
          students={pagedStudents}
          hasAnyStudents={students.length > 0}
          attRates={attRates}
          behavAvgs={behavAvgs}
          masteryLevel={masteryLevel}
          selectedRows={selectedRows}
          onToggleRow={toggleRow}
          onToggleAll={toggleAll}
          onOpenStudent={onOpenStudent}
          onEditStudent={onEditStudent}
          onDeleteStudent={handleDeleteStudent}
          onAddStudent={onAddStudent}
          onImportClick={() => fileInputRef.current?.click()}
        />

        <Pagination
          filteredCount={filteredStudents.length}
          pageSize={PAGE_SIZE}
          currentPage={safePage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
        />
      </div>
    </div>
  )
}
