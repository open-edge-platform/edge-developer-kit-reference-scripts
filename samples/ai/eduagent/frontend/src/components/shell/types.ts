// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export type View =
  | "dashboard"
  | "students"
  | "behavioral"
  | "add-student"
  | "edit-student"
  | "data-hub"
  | "attendance"
  | "take-attendance"
  | "mastery"
  | "exam-marker"
  | "reports"
  | "chatbot"
  | "assistants"

export type AttendanceReminderFrequency = "daily" | "weekly"

export interface ReminderSettings {
  attendanceFrequency: AttendanceReminderFrequency
  attendanceDay: number // weekly check day, 0=Sun … 6=Sat
  behavioralDay: number // 0=Sun … 6=Sat
  masteryTerm1Month: number // 1-12
  masteryTerm1Day: number // 1-31
  masteryTerm2Month: number
  masteryTerm2Day: number
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  attendanceFrequency: "daily",
  attendanceDay: 5,
  behavioralDay: 5,
  masteryTerm1Month: 6,
  masteryTerm1Day: 1,
  masteryTerm2Month: 12,
  masteryTerm2Day: 1,
}
