// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect } from "react"
import { ArrowLeft } from "lucide-react"
import {
  loadStudents,
  loadMasteryAssessments,
  loadCurriculumStandards,
  loadStandardRecords,
  computeMastery,
  loadObservations,
  type Student,
  type StudentMasteryResult,
  type MasteryAssessment,
  type Observation,
} from "../lib/studentStorage"
import { sanitizeInsightText } from "../lib/insightText"
import { safeSegment } from "../lib/safeUrl"
import AttendanceSection from "./student-profile/AttendanceSection"
import BehavioralSection from "./student-profile/BehavioralSection"
import CorrelationInsight from "./student-profile/CorrelationInsight"
import {
  loadStudentAttendance,
  loadStudentBehavioral,
} from "./student-profile/helpers"
import MasterySection from "./student-profile/MasterySection"
import ObservationsSection from "./student-profile/ObservationsSection"
import ProfileHeader from "./student-profile/ProfileHeader"
import QuickStats from "./student-profile/QuickStats"
import type {
  AttStats,
  BehavioralRatings,
  MonthlyAttEntry,
  WeeklyBehavioralEntry,
} from "./student-profile/types"

export default function StudentProfileView({
  student: studentRef,
  onEdit,
  onBack,
  backLabel,
}: {
  student: { id: string; name: string }
  onEdit?: (s: Student) => void
  onBack?: () => void
  backLabel?: string
}) {
  const [student, setStudent] = useState<Student | null>(null)
  const [behavioral, setBehavioral] = useState<BehavioralRatings | null>(null)
  const [attStats, setAttStats] = useState<AttStats>({
    rate: null,
    presentDays: 0,
    absentDays: 0,
    total: 0,
  })
  const [mastery, setMastery] = useState<StudentMasteryResult[]>([])
  const [weeklyBehavioral, setWeeklyBehavioral] = useState<
    WeeklyBehavioralEntry[]
  >([])
  const [monthlyAttendance, setMonthlyAttendance] = useState<MonthlyAttEntry[]>(
    [],
  )
  const [observations, setObservations] = useState<Observation[]>([])
  const [studentAssessments, setStudentAssessments] = useState<MasteryAssessment[]>(
    [],
  )
  const [correlationInsight, setCorrelationInsight] = useState<string | null>(
    null,
  )
  const [correlationInsightLoading, setCorrelationInsightLoading] =
    useState(false)
  const [correlationInsightOpen, setCorrelationInsightOpen] = useState(true)
  const [correlationInsightGeneratedAt, setCorrelationInsightGeneratedAt] =
    useState<string | null>(null)

  const cleanInsight = (insight: string | null) =>
    insight ? sanitizeInsightText(insight) : null

  const generateCorrelationInsight = async (id: string) => {
    setCorrelationInsightLoading(true)
    try {
      const res = await fetch(
        new Request(`/api/insights/correlation/${safeSegment(id)}`, {
          method: "POST",
        }),
      )
      const data = (await res.json()) as {
        insight: string
        generatedAt?: string
      }
      setCorrelationInsight(cleanInsight(data.insight))
      setCorrelationInsightGeneratedAt(data.generatedAt ?? null)
    } catch {
      /* non-critical */
    } finally {
      setCorrelationInsightLoading(false)
    }
  }

  useEffect(() => {
    ;(async () => {
      const [
        students,
        behav,
        att,
        assessmentsAll,
        standards,
        standardRecords,
        weeklyBehav,
        monthlyAtt,
        obs,
      ] = await Promise.all([
          loadStudents(),
          loadStudentBehavioral(studentRef.id),
          loadStudentAttendance(studentRef.id),
          loadMasteryAssessments(),
          loadCurriculumStandards(),
          loadStandardRecords(),
          fetch("/api/behavioral")
            .then((r) => r.json())
            .then((all) => {
              const allT = all as Record<
                string,
                Record<
                  string,
                  {
                    participation: number
                    collaboration: number
                    discipline: number
                    responsibility: number
                  }
                >
              >
              return Object.entries(allT)
                .filter(([, students]) => students[studentRef.id])
                .map(([wk, students]) => ({
                  weekKey: wk,
                  weekLabel: (() => {
                    const [yearStr, weekStr] = wk.split("-W")
                    const year = parseInt(yearStr),
                      week = parseInt(weekStr)
                    const jan4 = new Date(year, 0, 4)
                    const jan4Day = (jan4.getDay() + 6) % 7
                    const mon = new Date(jan4)
                    mon.setDate(jan4.getDate() - jan4Day + (week - 1) * 7)
                    return mon.toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })
                  })(),
                  ...students[studentRef.id],
                }))
                .sort((a, b) => a.weekKey.localeCompare(b.weekKey))
                .slice(-8)
            })
            .catch(() => []),
          fetch("/api/attendance")
            .then((r) => r.json())
            .then(
              (
                store: Record<
                  string,
                  { studentId: string; status: string; excuseReason?: string }[]
                >,
              ) => {
                const map: Record<string, { attended: number; total: number }> =
                  {}
                for (const [dateStr, records] of Object.entries(store)) {
                  const rec = records.find((r) => r.studentId === studentRef.id)
                  if (!rec) continue
                  const [yr, mo] = dateStr.split("-")
                  const key = `${yr}-${mo}`
                  if (!map[key]) map[key] = { attended: 0, total: 0 }
                  map[key].total++
                  if (
                    rec.status === "Present" ||
                    rec.status === "Late" ||
                    rec.status === "Late With Excuse"
                  )
                    map[key].attended++
                }
                return Object.entries(map)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([key, v]) => {
                    const [yr, mo] = key.split("-")
                    return {
                      monthKey: key,
                      monthLabel: new Date(
                        parseInt(yr),
                        parseInt(mo) - 1,
                      ).toLocaleDateString("en-US", {
                        month: "short",
                        year: "2-digit",
                      }),
                      rate: Math.round((v.attended / v.total) * 100),
                    }
                  })
              },
            )
            .catch(() => []),
          loadObservations(studentRef.id),
        ])
      setStudent(students.find((s) => s.id === studentRef.id) ?? null)
      setBehavioral(behav)
      setAttStats(att)
      setMastery(
        computeMastery(
          assessmentsAll.filter((r) => r.studentId === studentRef.id),
          standards,
          standardRecords,
        ),
      )
      // Store the raw assessments for the Overall Level quick-stat card
      setStudentAssessments(
        assessmentsAll
          .filter((a) => a.studentId === studentRef.id)
          .sort((a, b) => (b.term || "").localeCompare(a.term || "")),
      )
      setWeeklyBehavioral(weeklyBehav as WeeklyBehavioralEntry[])
      setMonthlyAttendance(monthlyAtt as MonthlyAttEntry[])
      setObservations(obs)

      // Load cached insight
      try {
        const cRes = await fetch(
          `/api/insights/correlation/${encodeURIComponent(studentRef.id)}`,
        )
        const cData = (await cRes.json()) as {
          insight: string | null
          generatedAt: string | null
        }
        if (cData.insight) {
          setCorrelationInsight(cleanInsight(cData.insight))
          setCorrelationInsightGeneratedAt(cData.generatedAt)
        } else {
          await generateCorrelationInsight(studentRef.id)
        }
      } catch {
        /* non-critical */
      }
    })()
  }, [studentRef.id])

  const handleExport = () => {
    const payload = {
      profile: student,
      attendance: attStats,
      behavioral,
      mastery: mastery.map((m) => ({
        subject: m.subject,
        achievedLevel: m.achievedLevel,
        masteredCount: m.masteredCount,
        totalCount: m.totalCount,
      })),
      observations,
      exportedAt: new Date().toISOString(),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${studentRef.id}_${studentRef.name.replace(/\s+/g, "_")}_profile.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="p-6 md:p-8 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {onBack && (
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-xs font-semibold text-[#00236f] hover:underline self-start -mb-2"
        >
          <ArrowLeft size={14} /> {backLabel ?? "Back"}
        </button>
      )}

      <ProfileHeader
        studentRef={studentRef}
        student={student}
        onExport={handleExport}
        onEdit={() => student && onEdit?.(student)}
      />

      <QuickStats
        attStats={attStats}
        behavioral={behavioral}
        studentAssessments={studentAssessments}
        mastery={mastery}
      />

      <CorrelationInsight
        insight={correlationInsight}
        loading={correlationInsightLoading}
        open={correlationInsightOpen}
        onToggleOpen={() => setCorrelationInsightOpen((v) => !v)}
        generatedAt={correlationInsightGeneratedAt}
        onRegenerate={() => generateCorrelationInsight(studentRef.id)}
      />

      <AttendanceSection
        attStats={attStats}
        monthlyAttendance={monthlyAttendance}
      />

      <BehavioralSection
        behavioral={behavioral}
        weeklyBehavioral={weeklyBehavioral}
      />

      <MasterySection mastery={mastery} />

      <ObservationsSection
        studentId={studentRef.id}
        observations={observations}
        onObservationsChange={setObservations}
      />
    </div>
  )
}
