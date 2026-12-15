// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import {
  computeMastery,
  type AttendanceStore,
  type BehavioralRatings,
  type CurriculumStandard,
  type MasteryAssessment,
  type Student,
} from "../../lib/studentStorage"
import { behavioralCategories, getWeekKey } from "../behavioral/helpers"
import { deduplicateByLatestTerm } from "../mastery/helpers"
import { isAttended } from "./helpers"
import type { View } from "./types"

export const ATTENDANCE_TARGET = 90
export const CHRONIC_ABSENCE_RATE = 80
const MIN_DAYS_FOR_RATE_FLAG = 3
const ABSENCE_STREAK_ALERT = 3
const PROFICIENT_LEVEL = 4
export const AT_RISK_LEVEL = 2
export const BEHAVIOR_SUPPORT_AVG = 2
const BEHAVIOR_DROP_ALERT = 1
const STALE_ATTENDANCE_DAYS = 3
const TREND_WINDOW = 5

type Severity = "high" | "medium"
export type RiskLevel = "High" | "Medium"
export type RiskArea = "attendance" | "mastery" | "behavior"

export interface RiskReason {
  area: RiskArea
  severity: Severity
  label: string
}

export interface StudentInsight {
  id: string
  name: string
  attendanceRate: number | null
  attendanceDays: number
  absenceStreak: number
  lowestLevel: number | null
  lowestLevelLabel: string | null
  lowestLevelSubject: string | null
  levelChange: number | null
  levelGain: number | null
  behaviorAvg: number | null
  behaviorChange: number | null
  riskScore: number
  riskLevel: RiskLevel | null
  reasons: RiskReason[]
}

export interface DailyAttendance {
  date: string
  rate: number
  absent: number
  total: number
}

export interface SubjectSummary {
  subject: string
  count: number
  avgLevel: number
  proficientPct: number
  atRiskCount: number
}

export interface BehaviorCategorySummary {
  key: keyof BehavioralRatings
  label: string
  avg: number
  prevAvg: number | null
}

export interface Insight {
  id: string
  tone: "alert" | "warning" | "positive" | "info"
  title: string
  detail: string
  action?: { label: string; view: View }
}

export interface Celebration {
  id: string
  name: string
  reason: string
}

export interface DashboardData {
  studentCount: number
  attendance: {
    rate: number | null
    recentRate: number | null
    prevRate: number | null
    daily: DailyAttendance[]
    lastDate: string | null
    daysSinceUpload: number | null
  }
  mastery: {
    total: number
    avgLevel: number | null
    proficientPct: number | null
    atRiskPct: number | null
    distribution: number[]
    bySubject: SubjectSummary[]
    avgTermChange: number | null
    improvedCount: number
    declinedCount: number
    topNextTarget: { standardCode: string; description: string; count: number } | null
  }
  behavior: {
    latestWeek: string | null
    prevWeek: string | null
    isCurrentWeekRated: boolean
    overallAvg: number | null
    prevOverallAvg: number | null
    ratedCount: number
    categories: BehaviorCategorySummary[]
  }
  students: StudentInsight[]
  insights: Insight[]
  celebrations: Celebration[]
}

const pct = (num: number, den: number) =>
  den > 0 ? Math.round((num / den) * 100) : 0

const mean = (xs: number[]) =>
  xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null

const round1 = (n: number) => Math.round(n * 10) / 10

const levelNum = (level: string) => {
  const m = level.match(/\d+/)
  return m ? parseInt(m[0], 10) : 0
}

const ratingsAvg = (r: BehavioralRatings) =>
  (r.participation + r.collaboration + r.discipline + r.responsibility) / 4

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function daysBetween(dateStr: string, today: Date): number {
  const [y, m, d] = dateStr.split("-").map(Number)
  const then = new Date(y, m - 1, d)
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((now.getTime() - then.getTime()) / 86400000)
}

export function computeDashboard(input: {
  students: Student[]
  attendance: AttendanceStore
  assessments: MasteryAssessment[]
  standards: CurriculumStandard[]
  behavior: Record<string, Record<string, BehavioralRatings>>
  today?: Date
}): DashboardData {
  const today = input.today ?? new Date()
  const names = new Map<string, string>()
  input.students.forEach((s) => names.set(s.id, s.fullName))

  // ── Attendance ────────────────────────────────────────────────────────────
  const dates = Object.keys(input.attendance)
    .filter((d) => (input.attendance[d]?.length ?? 0) > 0)
    .sort()
  const daily: DailyAttendance[] = dates.map((date) => {
    const recs = input.attendance[date]
    const attended = recs.filter((r) => isAttended(r.status)).length
    return {
      date,
      rate: pct(attended, recs.length),
      absent: recs.length - attended,
      total: recs.length,
    }
  })
  const rateFor = (rows: DailyAttendance[]) => {
    const total = rows.reduce((a, r) => a + r.total, 0)
    return total > 0
      ? pct(total - rows.reduce((a, r) => a + r.absent, 0), total)
      : null
  }
  const recentDays = daily.slice(-TREND_WINDOW)
  const prevDays = daily.slice(-TREND_WINDOW * 2, -TREND_WINDOW)
  const lastDate = dates.length > 0 ? dates[dates.length - 1] : null

  const attByStudent = new Map<string, boolean[]>()
  for (const date of dates) {
    for (const r of input.attendance[date]) {
      if (!names.has(r.studentId)) names.set(r.studentId, r.fullName)
      const list = attByStudent.get(r.studentId) ?? []
      list.push(isAttended(r.status))
      attByStudent.set(r.studentId, list)
    }
  }

  // ── Mastery ───────────────────────────────────────────────────────────────
  input.assessments.forEach((a) => {
    if (!names.has(a.studentId)) names.set(a.studentId, a.fullName)
  })
  const latestResults = computeMastery(
    deduplicateByLatestTerm(input.assessments),
    input.standards,
  ).filter((r) => r.achievedLevelNum > 0)

  const distribution = [0, 0, 0, 0, 0, 0]
  latestResults.forEach((r) => {
    distribution[Math.min(Math.max(r.achievedLevelNum, 1), 6) - 1]++
  })

  const subjectMap = new Map<string, number[]>()
  latestResults.forEach((r) => {
    const key = r.subject || "General"
    subjectMap.set(key, [...(subjectMap.get(key) ?? []), r.achievedLevelNum])
  })
  const bySubject: SubjectSummary[] = [...subjectMap.entries()]
    .map(([subject, levels]) => ({
      subject,
      count: levels.length,
      avgLevel: round1(mean(levels) ?? 0),
      proficientPct: pct(
        levels.filter((l) => l >= PROFICIENT_LEVEL).length,
        levels.length,
      ),
      atRiskCount: levels.filter((l) => l <= AT_RISK_LEVEL).length,
    }))
    .sort((a, b) => a.avgLevel - b.avgLevel)

  // Term-over-term change per student × subject (latest vs previous term)
  const termGroups = new Map<string, Map<string, number>>()
  input.assessments.forEach((a) => {
    const key = `${a.studentId}||${a.subject}`
    const terms = termGroups.get(key) ?? new Map<string, number>()
    terms.set(a.term || "Term 1", levelNum(a.overallLevel))
    termGroups.set(key, terms)
  })
  const levelChanges =  new Map<string, number[]>()
  const allChanges: number[] = []
  termGroups.forEach((terms, key) => {
    const sorted = [...terms.keys()].sort()
    if (sorted.length < 2) return
    const change =
      terms.get(sorted[sorted.length - 1])! - terms.get(sorted[sorted.length - 2])!
    const studentId = key.split("||")[0]
    levelChanges.set(studentId, [...(levelChanges.get(studentId) ?? []), change])
    allChanges.push(change)
  })

  const targetCounts = new Map<string, { description: string; count: number }>()
  latestResults.forEach((r) => {
    if (!r.nextTarget) return
    const entry = targetCounts.get(r.nextTarget.standardCode) ?? {
      description: r.nextTarget.description,
      count: 0,
    }
    entry.count++
    targetCounts.set(r.nextTarget.standardCode, entry)
  })
  const topTarget = [...targetCounts.entries()].sort(
    (a, b) => b[1].count - a[1].count,
  )[0]

  const masteryByStudent = new Map<string, typeof latestResults>()
  latestResults.forEach((r) => {
    masteryByStudent.set(r.studentId, [
      ...(masteryByStudent.get(r.studentId) ?? []),
      r,
    ])
  })

  // ── Behavior ──────────────────────────────────────────────────────────────
  const weeks = Object.keys(input.behavior)
    .filter((w) => Object.keys(input.behavior[w] ?? {}).length > 0)
    .sort()
  const latestWeek = weeks.length > 0 ? weeks[weeks.length - 1] : null
  const prevWeek = weeks.length > 1 ? weeks[weeks.length - 2] : null
  const latestRatings = latestWeek ? input.behavior[latestWeek] : {}
  const prevRatings = prevWeek ? input.behavior[prevWeek] : {}
  const catAvg = (
    ratings: Record<string, BehavioralRatings>,
    key: keyof BehavioralRatings,
  ) => mean(Object.values(ratings).map((r) => r[key]))
  const categories: BehaviorCategorySummary[] = latestWeek
    ? behavioralCategories.map(({ key, label }) => {
        const prev = prevWeek ? catAvg(prevRatings, key) : null
        return {
          key,
          label,
          avg: round1(catAvg(latestRatings, key) ?? 0),
          prevAvg: prev === null ? null : round1(prev),
        }
      })
    : []
  const overallAvg = mean(Object.values(latestRatings).map(ratingsAvg))
  const prevOverallAvg = prevWeek
    ? mean(Object.values(prevRatings).map(ratingsAvg))
    : null

  // ── Per-student risk profile ──────────────────────────────────────────────
  const studentIds = new Set<string>([
    ...input.students.map((s) => s.id),
    ...attByStudent.keys(),
    ...masteryByStudent.keys(),
    ...Object.keys(latestRatings),
  ])

  const students: StudentInsight[] = [...studentIds].map((id) => {
    const reasons: RiskReason[] = []
    const att = attByStudent.get(id) ?? []
    const attendanceRate =
      att.length > 0 ? pct(att.filter(Boolean).length, att.length) : null
    let absenceStreak = 0
    for (let i = att.length - 1; i >= 0 && !att[i]; i--) absenceStreak++

    if (absenceStreak >= ABSENCE_STREAK_ALERT) {
      reasons.push({
        area: "attendance",
        severity: "high",
        label: `Absent last ${absenceStreak} days`,
      })
    } else if (absenceStreak === ABSENCE_STREAK_ALERT - 1) {
      reasons.push({
        area: "attendance",
        severity: "medium",
        label: `Absent last ${absenceStreak} days`,
      })
    }
    if (attendanceRate !== null && att.length >= MIN_DAYS_FOR_RATE_FLAG) {
      if (attendanceRate < CHRONIC_ABSENCE_RATE) {
        reasons.push({
          area: "attendance",
          severity: "high",
          label: `Attendance ${attendanceRate}%`,
        })
      } else if (attendanceRate < ATTENDANCE_TARGET) {
        reasons.push({
          area: "attendance",
          severity: "medium",
          label: `Attendance ${attendanceRate}%`,
        })
      }
    }

    const mastery = masteryByStudent.get(id) ?? []
    const lowest = mastery.reduce<(typeof mastery)[number] | null>(
      (lo, r) => (!lo || r.achievedLevelNum < lo.achievedLevelNum ? r : lo),
      null,
    )
    mastery
      .filter((r) => r.achievedLevelNum <= AT_RISK_LEVEL)
      .forEach((r) =>
        reasons.push({
          area: "mastery",
          severity: "high",
          label: `${r.achievedLevel} in ${r.subject || "subject"}`,
        }),
      )
    const changes = levelChanges.get(id) ?? []
    const levelChange = changes.length > 0 ? Math.min(...changes) : null
    if (levelChange !== null && levelChange < 0) {
      reasons.push({
        area: "mastery",
        severity: "medium",
        label: `Dropped ${Math.abs(levelChange)} level${Math.abs(levelChange) === 1 ? "" : "s"} since last term`,
      })
    }

    const latest = latestRatings[id]
    const prev = prevRatings[id]
    const behaviorAvg = latest ? round1(ratingsAvg(latest)) : null
    const behaviorChange =
      latest && prev ? round1(ratingsAvg(latest) - ratingsAvg(prev)) : null
    if (behaviorAvg !== null && behaviorAvg < BEHAVIOR_SUPPORT_AVG) {
      reasons.push({
        area: "behavior",
        severity: "high",
        label: `Behavior ${behaviorAvg}/4`,
      })
    }
    if (behaviorChange !== null && behaviorChange <= -BEHAVIOR_DROP_ALERT) {
      reasons.push({
        area: "behavior",
        severity: "medium",
        label: `Behavior down ${Math.abs(behaviorChange)}`,
      })
    }

    // Weight multiple flagged areas more heavily than repeated flags in one area
    const areas = new Set(reasons.map((r) => r.area)).size
    const riskScore =
      reasons.reduce((s, r) => s + (r.severity === "high" ? 3 : 1), 0) +
      (areas > 1 ? (areas - 1) * 2 : 0)
    const riskLevel: RiskLevel | null =
      riskScore >= 3 ? "High" : riskScore >= 1 ? "Medium" : null

    return {
      id,
      name: names.get(id) ?? id,
      attendanceRate,
      attendanceDays: att.length,
      absenceStreak,
      lowestLevel: lowest ? lowest.achievedLevelNum : null,
      lowestLevelLabel: lowest ? lowest.achievedLevel : null,
      lowestLevelSubject: lowest ? lowest.subject : null,
      levelChange,
      levelGain: changes.length > 0 ? Math.max(...changes) : null,
      behaviorAvg,
      behaviorChange,
      riskScore,
      riskLevel,
      reasons,
    }
  })

  students.sort(
    (a, b) =>
      b.riskScore - a.riskScore ||
      (a.attendanceRate ?? 101) - (b.attendanceRate ?? 101) ||
      a.name.localeCompare(b.name),
  )

  const masteryTotal = latestResults.length
  const data: DashboardData = {
    studentCount: input.students.length || studentIds.size,
    attendance: {
      rate: rateFor(daily),
      recentRate: rateFor(recentDays),
      prevRate: rateFor(prevDays),
      daily,
      lastDate,
      daysSinceUpload: lastDate ? daysBetween(lastDate, today) : null,
    },
    mastery: {
      total: masteryTotal,
      avgLevel:
        masteryTotal > 0
          ? round1(mean(latestResults.map((r) => r.achievedLevelNum))!)
          : null,
      proficientPct:
        masteryTotal > 0
          ? pct(
              latestResults.filter((r) => r.achievedLevelNum >= PROFICIENT_LEVEL)
                .length,
              masteryTotal,
            )
          : null,
      atRiskPct:
        masteryTotal > 0
          ? pct(
              latestResults.filter((r) => r.achievedLevelNum <= AT_RISK_LEVEL)
                .length,
              masteryTotal,
            )
          : null,
      distribution,
      bySubject,
      avgTermChange: allChanges.length > 0 ? round1(mean(allChanges)!) : null,
      improvedCount: allChanges.filter((c) => c > 0).length,
      declinedCount: allChanges.filter((c) => c < 0).length,
      topNextTarget: topTarget
        ? { standardCode: topTarget[0], ...topTarget[1] }
        : null,
    },
    behavior: {
      latestWeek,
      prevWeek,
      isCurrentWeekRated: latestWeek === getWeekKey(today),
      overallAvg: overallAvg === null ? null : round1(overallAvg),
      prevOverallAvg: prevOverallAvg === null ? null : round1(prevOverallAvg),
      ratedCount: Object.keys(latestRatings).length,
      categories,
    },
    students,
    insights: [],
    celebrations: [],
  }
  data.insights = buildInsights(data)
  data.celebrations = buildCelebrations(students)
  return data
}

function buildInsights(d: DashboardData): Insight[] {
  const out: Insight[] = []
  const { attendance: att, mastery: mas, behavior: beh } = d

  const streaks = d.students.filter((s) => s.absenceStreak >= ABSENCE_STREAK_ALERT)
  if (streaks.length > 0) {
    out.push({
      id: "absence-streak",
      tone: "alert",
      title: `${plural(streaks.length, "student")} absent ${ABSENCE_STREAK_ALERT}+ days in a row`,
      detail: `${streaks
        .slice(0, 3)
        .map((s) => s.name)
        .join(", ")}${streaks.length > 3 ? ` and ${streaks.length - 3} more` : ""}. Consider contacting guardians.`,
      action: { label: "Review attendance", view: "attendance" },
    })
  }

  const chronic = d.students.filter(
    (s) =>
      s.attendanceRate !== null &&
      s.attendanceDays >= MIN_DAYS_FOR_RATE_FLAG &&
      s.attendanceRate < CHRONIC_ABSENCE_RATE,
  )
  if (chronic.length > 0) {
    out.push({
      id: "chronic-absence",
      tone: "alert",
      title: `${plural(chronic.length, "student")} below ${CHRONIC_ABSENCE_RATE}% attendance`,
      detail: "Chronic absence is a leading indicator of falling mastery.",
      action: { label: "Review attendance", view: "attendance" },
    })
  }

  if (att.recentRate !== null && att.prevRate !== null) {
    const delta = att.recentRate - att.prevRate
    if (delta <= -3) {
      out.push({
        id: "attendance-drop",
        tone: "warning",
        title: `Attendance fell ${Math.abs(delta)} pts recently`,
        detail: `${att.prevRate}% → ${att.recentRate}% over the last ${TREND_WINDOW} recorded days.`,
        action: { label: "Review attendance", view: "attendance" },
      })
    } else if (delta >= 3) {
      out.push({
        id: "attendance-rise",
        tone: "positive",
        title: `Attendance up ${delta} pts recently`,
        detail: `${att.prevRate}% → ${att.recentRate}% over the last ${TREND_WINDOW} recorded days.`,
      })
    }
  }

  const weakest = mas.bySubject[0]
  if (mas.bySubject.length > 1 && weakest.atRiskCount > 0) {
    out.push({
      id: "weak-subject",
      tone: "warning",
      title: `${weakest.subject} needs the most support`,
      detail: `Lowest average across subjects (Level ${weakest.avgLevel}), ${plural(weakest.atRiskCount, "student")} at Level 1–2.`,
      action: { label: "Open mastery", view: "mastery" },
    })
  } else if (weakest && weakest.atRiskCount > 0) {
    out.push({
      id: "weak-subject",
      tone: "warning",
      title: `${plural(weakest.atRiskCount, "student")}       at Level 1–2 in ${weakest.subject}`,
            detail: `Class average is Level ${weakest.avgLevel}; plan targeted intervention for these students.`,
      action: { label: "Open mastery", view: "mastery" },
    })
  }

  if (mas.declinedCount > 0) {
    out.push({
      id: "level-decline",
      tone: "warning",
      title: `${mas.declinedCount} subject result${mas.declinedCount === 1 ? "" : "s"} dropped a level`,
      detail: `Compared with the previous term (${mas.improvedCount} improved).`,
      action: { label: "Open mastery", view: "mastery" },
    })
  }

  if (mas.topNextTarget && mas.topNextTarget.count >= 2) {
    out.push({
      id: "group-target",
      tone: "info",
      title: `Group teaching opportunity: standard ${mas.topNextTarget.standardCode}`,
      detail: `${mas.topNextTarget.count} students share "${mas.topNextTarget.description}" as their next target.`,
      action: { label: "Open mastery", view: "mastery" },
    })
  }

  if (beh.categories.length > 0) {
    const low = [...beh.categories].sort((a, b) => a.avg - b.avg)[0]
    if (low.avg < 3) {
      out.push({
        id: "behavior-low",
        tone: "info",
        title: `${low.label} is the lowest-rated behavior`,
        detail: `Class average ${low.avg}/4 in the latest rated week.`,
        action: { label: "Open behavior", view: "behavioral" },
      })
    }
  }

  if (!beh.isCurrentWeekRated && d.studentCount > 0) {
    out.push({
      id: "behavior-missing",
      tone: "info",
      title: "This week's behavior ratings are not entered",
      detail: beh.latestWeek
        ? "Ratings keep student risk profiles up to date."
        : "No behavior ratings recorded yet.",
      action: { label: "Rate behavior", view: "behavioral" },
    })
  }

  if (att.daysSinceUpload !== null && att.daysSinceUpload > STALE_ATTENDANCE_DAYS) {
    out.push({
      id: "attendance-stale",
      tone: "info",
      title: `No attendance uploaded for ${att.daysSinceUpload} days`,
      detail: "Upload the latest register so alerts stay accurate.",
      action: { label: "Go to Data Hub", view: "data-hub" },
    })
  } else if (att.lastDate === null && d.studentCount > 0) {
    out.push({
      id: "attendance-none",
      tone: "info",
      title: "No attendance data yet",
      detail: "Upload an attendance CSV to enable attendance alerts.",
      action: { label: "Go to Data Hub", view: "data-hub" },
    })
  }

  if (mas.total === 0 && d.studentCount > 0) {
    out.push({
      id: "mastery-none",
      tone: "info",
      title: "No mastery data yet",
      detail: "Enter or upload mastery assessments to track levels.",
      action: { label: "Open mastery", view: "mastery" },
    })
  }

  return out
}

function buildCelebrations(students: StudentInsight[]): Celebration[] {
  const out: Celebration[] = []
  students.forEach((s) => {
    if (s.levelGain !== null && s.levelGain > 0) {
      out.push({
        id: s.id,
        name: s.name,
        reason: `Up ${s.levelGain} level${s.levelGain === 1 ? "" : "s"} since last term`,
      })
    } else if (s.behaviorChange !== null && s.behaviorChange >= BEHAVIOR_DROP_ALERT) {
      out.push({ id: s.id, name: s.name, reason: `Behavior up ${s.behaviorChange}` })
    } else if (s.attendanceRate === 100 && s.attendanceDays >= TREND_WINDOW) {
      out.push({ id: s.id, name: s.name, reason: "Perfect attendance" })
    }
  })
  return out
}
