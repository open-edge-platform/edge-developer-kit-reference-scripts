// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useRef, useState, useCallback } from "react"
import {
  Bell,
  CalendarDays,
  Brain,
  BarChart2,
  ArrowRight,
} from "lucide-react"
import {
  loadAttendanceStore,
  loadAllWeeklyRatings,
  loadMasteryAssessments,
} from "../../lib/studentStorage"
import type { ReminderSettings, View } from "./types"
import { getWeekKey } from "../behavioral/helpers"
import { writePref } from "../../lib/clientPrefs"

const ATTENDANCE_SKIPPED_KEY = "eduagent-attendance-skipped"
const DAILY_LOOKBACK_DAYS = 7

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function loadSkippedDates(): Set<string> {
  try {
    const raw = localStorage.getItem(ATTENDANCE_SKIPPED_KEY)
    return new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    return new Set()
  }
}

function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  })
}

/**
 * Weekdays with no attendance that are still due, oldest first.
 * - daily: the last 7 days up to today (so a missed day keeps showing).
 * - weekly: Monday..check day of the most recent check day, kept until resolved.
 * Days before the first recorded attendance, and days marked "no school",
 * are ignored.
 */
function findMissingAttendanceDates(
  today: Date,
  store: Record<string, unknown[]>,
  settings: ReminderSettings,
  skipped: Set<string>,
): string[] {
  const todayStr = toDateStr(today)
  const recorded = Object.keys(store).filter((k) => store[k]?.length)
  const earliest = recorded.length ? recorded.sort()[0] : todayStr

  const candidates: Date[] = []
  if (settings.attendanceFrequency === "weekly") {
    const anchor = new Date(today)
    anchor.setDate(
      today.getDate() - ((today.getDay() - settings.attendanceDay + 7) % 7),
    )
    const monday = new Date(anchor)
    monday.setDate(anchor.getDate() - ((anchor.getDay() + 6) % 7))
    for (const d = new Date(monday); d <= anchor; d.setDate(d.getDate() + 1)) {
      candidates.push(new Date(d))
    }
  } else {
    for (let i = DAILY_LOOKBACK_DAYS - 1; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      candidates.push(d)
    }
  }

  return candidates
    .filter((d) => d.getDay() >= 1 && d.getDay() <= 5)
    .map(toDateStr)
    .filter((s) => s >= earliest && !skipped.has(s) && !store[s]?.length)
}

export default function ReminderBell({
  view,
  reminderSettings,
  onNavigate,
}: {
  view: View
  reminderSettings: ReminderSettings
  onNavigate: (v: View) => void
}) {
  const [bellOpen, setBellOpen] = useState(false)
  const [reminders, setReminders] = useState({
    attendanceMissing: [] as string[],
    behavioral: false,
    mastery: false,
    masteryTerm: "Term 1" as "Term 1" | "Term 2",
  })
  const bellRef = useRef<HTMLDivElement>(null)

  const refreshReminders = useCallback(async () => {
    const today = new Date()
    const dayOfWeek = today.getDay()
    const month = today.getMonth() + 1
    const date = today.getDate()
    const isBehavioralDay = dayOfWeek === reminderSettings.behavioralDay
    const inTerm1Window =
      month > reminderSettings.masteryTerm1Month ||
      (month === reminderSettings.masteryTerm1Month &&
        date >= reminderSettings.masteryTerm1Day)
    const inTerm2Window =
      month > reminderSettings.masteryTerm2Month ||
      (month === reminderSettings.masteryTerm2Month &&
        date >= reminderSettings.masteryTerm2Day)
    const isMasteryPeriod = inTerm1Window || inTerm2Window
    const masteryCheckTerm = inTerm2Window ? "Term 2" : "Term 1"
    const [store, allRatings, masteryAssessments] = await Promise.all([
      loadAttendanceStore(),
      loadAllWeeklyRatings(),
      loadMasteryAssessments(),
    ])
    const currentWeekKey = getWeekKey(today)
    const attendanceMissing = findMissingAttendanceDates(
      today,
      store,
      reminderSettings,
      loadSkippedDates(),
    )
    setReminders({
      attendanceMissing,
      behavioral:
        isBehavioralDay &&
        (!allRatings[currentWeekKey] ||
          Object.keys(allRatings[currentWeekKey]).length === 0),
      mastery:
        isMasteryPeriod &&
        !masteryAssessments.some((a) => a.term === masteryCheckTerm),
      masteryTerm: masteryCheckTerm,
    })
  }, [reminderSettings])

  // Re-check whenever settings change or the user navigates to a new view
  useEffect(() => {
    refreshReminders()
  }, [refreshReminders, view])

  // Re-check when the bell is opened so the dropdown is always fresh
  useEffect(() => {
    if (bellOpen) refreshReminders()
  }, [bellOpen, refreshReminders])

  useEffect(() => {
    if (!bellOpen) return
    const handleClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClick)
    return () => document.removeEventListener("mousedown", handleClick)
  }, [bellOpen])

  const skipMissingAttendance = () => {
    const skipped = loadSkippedDates()
    reminders.attendanceMissing.forEach((d) => skipped.add(d))
    writePref(ATTENDANCE_SKIPPED_KEY, JSON.stringify([...skipped]))
    refreshReminders()
  }

  const missingDates = reminders.attendanceMissing
  const todayStr = toDateStr(new Date())
  const attendanceMessage =
    missingDates.length === 1
      ? missingDates[0] === todayStr
        ? "Today's attendance hasn't been recorded yet."
        : `Attendance for ${formatShortDate(missingDates[0])} hasn't been recorded.`
      : `Attendance is missing for ${missingDates.length} days: ${missingDates
          .slice(0, 3)
          .map(formatShortDate)
          .join(", ")}${missingDates.length > 3 ? ", …" : ""}.`

  const reminderItems = [
    missingDates.length > 0 && {
      key: "attendance",
      icon: CalendarDays,
      label: "Attendance",
      message: attendanceMessage,
      view: "attendance" as const,
      onSkip: skipMissingAttendance,
    },
    reminders.behavioral && {
      key: "behavioral",
      icon: Brain,
      label: "Behavioral Ratings",
      message: "Behavioral ratings for this week are missing.",
      view: "behavioral" as const,
    },
    reminders.mastery && {
      key: "mastery",
      icon: BarChart2,
      label: "Mastery Assessment",
      message: `No ${reminders.masteryTerm} mastery data entered yet.`,
      view: "mastery" as const,
    },
  ].filter(Boolean) as {
    key: string
    icon: typeof CalendarDays
    label: string
    message: string
    view: "attendance" | "behavioral" | "mastery"
    onSkip?: () => void
  }[]
  const count = reminderItems.length

  return (
    <div ref={bellRef} className="relative">
      <button
        onClick={() => setBellOpen((v) => !v)}
        className="relative p-2 rounded-full hover:bg-[#f0f4f8] transition-colors text-[#444651]"
      >
        <Bell size={20} />
        {count > 0 && (
          <span className="absolute top-1 right-1 w-4 h-4 bg-[#ba1a1a] text-white text-[9px] font-bold rounded-full flex items-center justify-center">
            {count}
          </span>
        )}
      </button>
      {bellOpen && (
        <div className="absolute right-0 top-full mt-2 w-80 bg-white rounded-xl border border-[#c5c5d3] shadow-lg z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-[#c5c5d3] bg-[#f6fafe] flex items-center justify-between">
            <span className="text-sm font-bold text-[#171c1f]">
              Reminders
            </span>
            {count > 0 && (
              <span className="text-xs text-[#757682]">{count} pending</span>
            )}
          </div>
          {count > 0 ? (
            <div className="divide-y divide-[#c5c5d3]/50">
              {reminderItems.map(
                ({ key, icon: Icon, label, message, view, onSkip }) => (
                <div key={key} className="px-4 py-3 flex items-start gap-3">
                  <div className="mt-0.5 p-1.5 bg-[#fef3c7] rounded-lg shrink-0">
                    <Icon size={14} className="text-[#92400e]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-bold text-[#171c1f]">
                        {label}
                      </span>
                    </div>
                    <p className="text-xs text-[#444651]">{message}</p>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1 mt-0.5">
                    <button
                      onClick={() => {
                        onNavigate(view)
                        setBellOpen(false)
                      }}
                      className="flex items-center gap-1 text-xs font-semibold text-[#00236f] hover:text-[#4059aa] transition-colors"
                    >
                      Enter <ArrowRight size={12} />
                    </button>
                    {onSkip && (
                      <button
                        onClick={onSkip}
                        title="Holiday or no class — stop reminding for these days"
                        className="text-[11px] text-[#757682] hover:text-[#444651] transition-colors"
                      >
                        No school
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-4 py-6 text-center text-xs text-[#757682]">
              All data is up to date!
            </div>
          )}
        </div>
      )}
    </div>
  )
}
