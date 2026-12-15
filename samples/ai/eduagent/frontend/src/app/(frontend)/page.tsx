// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Sidebar from "../../components/shell/Sidebar"
import Topbar from "../../components/shell/Topbar"
import HelpFeedbackModal from "../../components/shell/HelpFeedbackModal"
import SettingsModal from "../../components/shell/SettingsModal"
import MainContent from "../../components/shell/MainContent"
import {
  DEFAULT_REMINDER_SETTINGS,
  type ReminderSettings,
  type View,
} from "../../components/shell/types"
import type { Student } from "../../lib/studentStorage"
import { writePref } from "../../lib/clientPrefs"

// ─── Main shell ─────────────────────────────────────────────────────────────────────────────
export default function EduMasteryDashboard() {
  const router = useRouter()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [view, setView] = useState<View>("dashboard")
  const [openStudentTabs, setOpenStudentTabs] = useState<
    { id: string; name: string }[]
  >([])
  const [activeStudentId, setActiveStudentId] = useState<string | null>(null)
  const [reportStudentId, setReportStudentId] = useState<string | undefined>(
    undefined,
  )
  const [editingStudent, setEditingStudent] = useState<Student | null>(null)
  const [loggingOut, setLoggingOut] = useState(false)
  const [agentsExpanded, setAgentsExpanded] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [reminderSettings, setReminderSettings] = useState<ReminderSettings>(
    () => {
      if (typeof window === "undefined") return DEFAULT_REMINDER_SETTINGS
      try {
        const saved = localStorage.getItem("eduagent-reminder-settings")
        return saved
          ? {
              ...DEFAULT_REMINDER_SETTINGS,
              ...(JSON.parse(saved) as Partial<ReminderSettings>),
            }
          : DEFAULT_REMINDER_SETTINGS
      } catch {
        return DEFAULT_REMINDER_SETTINGS
      }
    },
  )

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await fetch("/api/app/logout", { method: "POST", credentials: "include" })
    } finally {
      router.push("/login")
      router.refresh()
    }
  }

  const handleNavigate = (v: View) => {
    setView(v)
    setActiveStudentId(null)
    if (v !== "reports") setReportStudentId(undefined)
  }

  const generateReportForStudent = (student: { id: string; name: string }) => {
    setReportStudentId(student.id)
    setActiveStudentId(null)
    setView("reports")
  }

  const openStudentProfile = (student: { id: string; name: string }) => {
    setOpenStudentTabs((prev) =>
      prev.find((t) => t.id === student.id) ? prev : [...prev, student],
    )
    setActiveStudentId(student.id)
  }

  const updateReminderSettings = (patch: Partial<ReminderSettings>) => {
    setReminderSettings((prev) => {
      const next = { ...prev, ...patch }
      writePref("eduagent-reminder-settings", JSON.stringify(next))
      return next
    })
  }

  const activeStudent = openStudentTabs.find((t) => t.id === activeStudentId)

  return (
    <div className="bg-[#f6fafe] text-[#171c1f] font-sans min-h-screen flex">
      <Sidebar
        mobileMenuOpen={mobileMenuOpen}
        view={view}
        onNavigate={handleNavigate}
        agentsExpanded={agentsExpanded}
        onToggleAgents={() => setAgentsExpanded((v) => !v)}
        onHelpOpen={() => setHelpOpen(true)}
        onLogout={handleLogout}
        loggingOut={loggingOut}
      />

      {/* Main content */}
      <main className="flex-1 md:ml-64 flex flex-col min-h-screen overflow-x-hidden">
        <Topbar
          onToggleMobileMenu={() => setMobileMenuOpen(!mobileMenuOpen)}
          view={view}
          reminderSettings={reminderSettings}
          onNavigate={handleNavigate}
          onHelpOpen={() => setHelpOpen(true)}
          onSettingsOpen={() => setSettingsOpen(true)}
        />

        <MainContent
          view={view}
          activeStudent={activeStudent}
          editingStudent={editingStudent}
          reportStudentId={reportStudentId}
          onEditFromProfile={(s) => {
            setEditingStudent(s)
            setActiveStudentId(null)
            setView("edit-student")
          }}
          onCloseProfile={() => setActiveStudentId(null)}
          onNavigate={handleNavigate}
          onOpenStudent={openStudentProfile}
          onGenerateReport={generateReportForStudent}
          onAddStudent={() => setView("add-student")}
          onEditStudent={(student) => {
            setEditingStudent(student)
            setView("edit-student")
          }}
          onBackToStudents={() => setView("students")}
          onBackFromEdit={() => {
            setEditingStudent(null)
            setView("students")
          }}
        />
      </main>

      <HelpFeedbackModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        reminderSettings={reminderSettings}
        onUpdateReminderSettings={updateReminderSettings}
      />
    </div>
  )
}
