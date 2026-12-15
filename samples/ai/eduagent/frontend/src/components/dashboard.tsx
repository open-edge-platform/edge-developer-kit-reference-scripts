// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useCallback, useEffect, useState } from "react"
import {
  CalendarCheck,
  GraduationCap,
  RefreshCw,
  Smile,
  Users,
} from "lucide-react"
import {
  loadAllWeeklyRatings,
  loadAttendanceStore,
  loadCurriculumStandards,
  loadMasteryAssessments,
  loadStudents,
} from "../lib/studentStorage"
import { formatDateShort } from "./attendance/helpers"
import { formatWeekLabel } from "./behavioral/helpers"
import { ATTENDANCE_TARGET, computeDashboard, type DashboardData } from "./dashboard/analytics"
import AttendanceTrendCard from "./dashboard/AttendanceTrendCard"
import BehaviorCard from "./dashboard/BehaviorCard"
import CelebrationsCard from "./dashboard/CelebrationsCard"
import InsightsPanel from "./dashboard/InsightsPanel"
import KpiCard from "./dashboard/KpiCard"
import MasteryCard from "./dashboard/MasteryCard"
import QuickNoteCard from "./dashboard/QuickNoteCard"
import StudentWatchlist from "./dashboard/StudentWatchlist"
import type { StudentRef, View } from "./dashboard/types"

export default function DashboardView({
  onNavigate,
  onOpenStudent,
  onGenerateReport,
}: {
  onNavigate: (v: View) => void
  onOpenStudent: (s: StudentRef) => void
  onGenerateReport: (s: StudentRef) => void
}) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const [students, attendance, assessments, standards, behavior] =
        await Promise.all([
          loadStudents(),
          loadAttendanceStore(),
          loadMasteryAssessments(),
          loadCurriculumStandards(),
          loadAllWeeklyRatings(),
        ])
      setData(
        computeDashboard({ students, attendance, assessments, standards, behavior }),
      )
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (!data) {
    return (
      <div className="p-6 flex-1 flex items-center justify-center text-sm text-[#757682]">
        {error ? (
          <button onClick={load} className="text-[#00236f] font-semibold hover:underline">
            Could not load dashboard data. Retry
          </button>
        ) : (
          "Loading dashboard…"
        )}
      </div>
    )
  }

  const { attendance: att, mastery: mas, behavior: beh } = data
  const flagged = data.students.filter((s) => s.riskLevel !== null)
  const highRisk = flagged.filter((s) => s.riskLevel === "High").length
  const hasAnyData =
    att.daily.length > 0 || mas.total > 0 || beh.latestWeek !== null
  const attDelta =
    att.recentRate !== null && att.prevRate !== null
      ? att.recentRate - att.prevRate
      : null
  const behDelta =
    beh.overallAvg !== null && beh.prevOverallAvg !== null
      ? Math.round((beh.overallAvg - beh.prevOverallAvg) * 10) / 10
      : null

  return (
    <div className="p-6 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3">
        <div>
          <h2 className="text-2xl font-bold text-[#171c1f]">Class Overview</h2>
          <p className="text-sm text-[#444651]">
            {new Date().toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
            {att.lastDate && ` · Attendance updated ${formatDateShort(att.lastDate)}`}
            {beh.latestWeek && ` · Behavior: ${formatWeekLabel(beh.latestWeek).split(" · ")[0]}`}
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-1 text-xs font-semibold text-[#00236f] border border-[#c5c5d3] bg-white px-3 py-1.5 rounded-lg hover:bg-[#f0f4f8] disabled:opacity-50 transition-colors"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Students Needing Attention"
          icon={Users}
          value={hasAnyData ? String(flagged.length) : "-"}
          unit={`of ${data.studentCount}`}
          tone={highRisk > 0 ? "alert" : flagged.length === 0 && hasAnyData ? "good" : "default"}
          footer={
            hasAnyData
              ? `${highRisk} high risk · ${flagged.length - highRisk} medium risk`
              : "No attendance, mastery, or behavior data yet"
          }
          progress={
            data.studentCount > 0 && hasAnyData
              ? (flagged.length / data.studentCount) * 100
              : null
          }
          onClick={() => onNavigate("students")}
        />
        <KpiCard
          label="Attendance Rate"
          icon={CalendarCheck}
          value={att.rate !== null ? `${att.rate}%` : "-"}
          delta={attDelta}
          deltaSuffix=" pts"
          deltaLabel="Last 5 recorded days vs the 5 before"
          tone={att.rate !== null && att.rate < ATTENDANCE_TARGET ? "alert" : "default"}
          sparkline={att.daily.slice(-10).map((d) => d.rate)}
          footer={
            att.rate !== null
              ? `Last 5 days ${att.recentRate}% · target ${ATTENDANCE_TARGET}%`
              : "No attendance data uploaded yet"
          }
          onClick={() => onNavigate("attendance")}
        />
        <KpiCard
          label="Proficient (L4+)"
          icon={GraduationCap}
          value={mas.proficientPct !== null ? `${mas.proficientPct}%` : "-"}
          delta={mas.avgTermChange}
          deltaSuffix=" levels"
          deltaLabel="Average level change vs previous term"
          progress={mas.proficientPct}
          footer={
            mas.avgLevel !== null
              ? `Avg L${mas.avgLevel} · ${mas.atRiskPct}% at L1–L2`
              : "No mastery assessments yet"
          }
          onClick={() => onNavigate("mastery")}
        />
        <KpiCard
          label="Behavior Average"
          icon={Smile}
          value={beh.overallAvg !== null ? String(beh.overallAvg) : "-"}
          unit={beh.overallAvg !== null ? "/ 4" : undefined}
          delta={behDelta}
          deltaLabel="Change vs previous rated week"
          progress={beh.overallAvg !== null ? (beh.overallAvg / 4) * 100 : null}
          footer={
            beh.latestWeek
              ? `${beh.ratedCount} students rated${beh.isCurrentWeekRated ? " this week" : " · this week pending"}`
              : "No behavior ratings yet"
          }
          onClick={() => onNavigate("behavioral")}
        />
      </div>

      {/* Insights + celebrations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 relative">
          <div className="lg:absolute lg:inset-0">
            <InsightsPanel insights={data.insights} onNavigate={onNavigate} />
          </div>
        </div>
        <div className="flex flex-col gap-6">
          <CelebrationsCard
            celebrations={data.celebrations}
            onOpenStudent={onOpenStudent}
          />
          <QuickNoteCard />
        </div>
      </div>

      {/* Watchlist */}
      <StudentWatchlist
        students={data.students}
        hasAnyData={hasAnyData}
        onViewAll={() => onNavigate("students")}
        onOpenStudent={onOpenStudent}
        onGenerateReport={onGenerateReport}
      />

      {/* Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <AttendanceTrendCard
            daily={att.daily}
            onViewAttendance={() => onNavigate("attendance")}
          />
        </div>
        <BehaviorCard
          categories={beh.categories}
          latestWeek={beh.latestWeek}
          ratedCount={beh.ratedCount}
          onViewBehavior={() => onNavigate("behavioral")}
        />
      </div>

      <MasteryCard
        distribution={mas.distribution}
        bySubject={mas.bySubject}
        onViewMastery={() => onNavigate("mastery")}
      />
    </div>
  )
}
