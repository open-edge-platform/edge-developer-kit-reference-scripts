// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState } from "react"
import { X } from "lucide-react"
import {
  type InsightFrequency,
  INSIGHT_SCHEDULE_KEY,
} from "../../lib/insightSchedule"
import type { ReminderSettings } from "./types"
import { writePref } from "../../lib/clientPrefs"

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]
const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]

export default function SettingsModal({
  open,
  onClose,
  reminderSettings,
  onUpdateReminderSettings,
}: {
  open: boolean
  onClose: () => void
  reminderSettings: ReminderSettings
  onUpdateReminderSettings: (patch: Partial<ReminderSettings>) => void
}) {
  const [insightFrequency, setInsightFrequency] = useState<InsightFrequency>(
    () => {
      if (typeof window === "undefined") return "weekly"
      try {
        const saved = localStorage.getItem(INSIGHT_SCHEDULE_KEY)
        if (saved === "monthly") return "monthly"
      } catch {
        /* ignore */
      }
      return "weekly"
    },
  )

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[60] flex">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative ml-auto h-full w-80 bg-white shadow-xl flex flex-col border-l border-[#c5c5d3]">
        <div className="px-5 py-4 border-b border-[#c5c5d3] bg-[#f6fafe] flex items-center justify-between">
          <span className="text-sm font-bold text-[#171c1f]">Settings</span>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-[#dfe3e7] transition-colors text-[#444651]"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col gap-6">
          {/* Attendance */}
          <div>
            <h3 className="text-xs font-bold text-[#444651] uppercase tracking-wider mb-1">
              Attendance Reminder
            </h3>
            <p className="text-xs text-[#757682] mb-3">
              <strong>Daily</strong> = remind on weekdays, including any
              missed day in the last 7 days. <strong>Weekly</strong> = from
              the chosen day, remind about any weekday that week still
              missing, until it&apos;s filled in.
            </p>
            <div className="flex rounded-lg border border-[#c5c5d3] overflow-hidden">
              {(["daily", "weekly"] as const).map((freq) => (
                <button
                  key={freq}
                  onClick={() =>
                    onUpdateReminderSettings({ attendanceFrequency: freq })
                  }
                  className={`flex-1 py-2 text-xs font-semibold transition-colors ${
                    reminderSettings.attendanceFrequency === freq
                      ? "bg-[#00236f] text-white"
                      : "bg-white text-[#444651] hover:bg-[#dfe3e7]"
                  }`}
                >
                  {freq === "daily" ? "Daily" : "Weekly"}
                </button>
              ))}
            </div>
            {reminderSettings.attendanceFrequency === "weekly" && (
              <select
                value={reminderSettings.attendanceDay}
                onChange={(e) =>
                  onUpdateReminderSettings({
                    attendanceDay: Number(e.target.value),
                  })
                }
                className="w-full mt-2 border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm text-[#171c1f] bg-white focus:outline-none focus:ring-2 focus:ring-[#00236f]/20"
              >
                {DAYS_OF_WEEK.map((d, i) => (
                  <option key={i} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Behavioral */}
          <div>
            <h3 className="text-xs font-bold text-[#444651] uppercase tracking-wider mb-1">
              Behavioral Reminder
            </h3>
            <p className="text-xs text-[#757682] mb-2">
              Remind on this day if the week&apos;s ratings are missing.
            </p>
            <select
              value={reminderSettings.behavioralDay}
              onChange={(e) =>
                onUpdateReminderSettings({
                  behavioralDay: Number(e.target.value),
                })
              }
              className="w-full border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm text-[#171c1f] bg-white focus:outline-none focus:ring-2 focus:ring-[#00236f]/20"
            >
              {DAYS_OF_WEEK.map((d, i) => (
                <option key={i} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {/* Mastery Term 1 */}
          <div>
            <h3 className="text-xs font-bold text-[#444651] uppercase tracking-wider mb-1">
              Mastery — Term 1 Start Date
            </h3>
            <p className="text-xs text-[#757682] mb-2">
              Remind from this date if no Term 1 mastery data is entered.
            </p>
            <div className="flex gap-2">
              <select
                value={reminderSettings.masteryTerm1Month}
                onChange={(e) =>
                  onUpdateReminderSettings({
                    masteryTerm1Month: Number(e.target.value),
                  })
                }
                className="flex-1 border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#00236f]/20"
              >
                {MONTHS.map((m, i) => (
                  <option key={i} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={31}
                value={reminderSettings.masteryTerm1Day}
                onChange={(e) =>
                  onUpdateReminderSettings({
                    masteryTerm1Day: Math.min(
                      31,
                      Math.max(1, Number(e.target.value)),
                    ),
                  })
                }
                className="w-16 border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm text-center bg-white focus:outline-none focus:ring-2 focus:ring-[#00236f]/20"
              />
            </div>
          </div>

          {/* Mastery Term 2 */}
          <div>
            <h3 className="text-xs font-bold text-[#444651] uppercase tracking-wider mb-1">
              Mastery — Term 2 Start Date
            </h3>
            <p className="text-xs text-[#757682] mb-2">
              Remind from this date if no Term 2 mastery data is entered.
            </p>
            <div className="flex gap-2">
              <select
                value={reminderSettings.masteryTerm2Month}
                onChange={(e) =>
                  onUpdateReminderSettings({
                    masteryTerm2Month: Number(e.target.value),
                  })
                }
                className="flex-1 border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#00236f]/20"
              >
                {MONTHS.map((m, i) => (
                  <option key={i} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={31}
                value={reminderSettings.masteryTerm2Day}
                onChange={(e) =>
                  onUpdateReminderSettings({
                    masteryTerm2Day: Math.min(
                      31,
                      Math.max(1, Number(e.target.value)),
                    ),
                  })
                }
                className="w-16 border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm text-center bg-white focus:outline-none focus:ring-2 focus:ring-[#00236f]/20"
              />
            </div>
          </div>

          {/* Insight Auto-Generation */}
          <div className="border-t border-[#dfe3e7] pt-5">
            <h3 className="text-xs font-bold text-[#444651] uppercase tracking-wider mb-1">
              Insight Auto-Generation
            </h3>
            <p className="text-xs text-[#757682] mb-3">
              Insights are refreshed automatically at the start of each
              period. <strong>Weekly</strong> = every Monday.{" "}
              <strong>Monthly</strong> = every 1st of the month.
            </p>
            <div className="flex rounded-lg border border-[#c5c5d3] overflow-hidden">
              {(["weekly", "monthly"] as InsightFrequency[]).map((freq) => (
                <button
                  key={freq}
                  onClick={() => {
                    setInsightFrequency(freq)
                    writePref(INSIGHT_SCHEDULE_KEY, freq)
                  }}
                  className={`flex-1 py-2 text-xs font-semibold transition-colors ${
                    insightFrequency === freq
                      ? "bg-[#00236f] text-white"
                      : "bg-white text-[#444651] hover:bg-[#dfe3e7]"
                  }`}
                >
                  {freq === "weekly" ? "Weekly (Mon)" : "Monthly (1st)"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
