// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { Menu, HelpCircle, Settings } from "lucide-react"
import ReminderBell from "./ReminderBell"
import type { ReminderSettings, View } from "./types"

export default function Topbar({
  onToggleMobileMenu,
  view,
  reminderSettings,
  onNavigate,
  onHelpOpen,
  onSettingsOpen,
}: {
  onToggleMobileMenu: () => void
  view: View
  reminderSettings: ReminderSettings
  onNavigate: (v: View) => void
  onHelpOpen: () => void
  onSettingsOpen: () => void
}) {
  return (
    <header className="flex items-center justify-between px-6 w-full sticky top-0 z-50 bg-[#f6fafe] h-16 border-b border-[#c5c5d3] shadow-sm text-[#00236f]">
      <div className="flex items-center gap-4">
        <button
          className="md:hidden p-2 rounded-full hover:bg-[#f0f4f8] transition-colors"
          onClick={onToggleMobileMenu}
        >
          <Menu size={24} />
        </button>
        <h1 className="text-2xl font-bold text-[#00236f] hidden lg:block">
          EduAgent - Automated Student Reporting System
        </h1>
        <h1 className="text-xl font-bold text-[#00236f] lg:hidden">EduAgent</h1>
      </div>
      <div className="flex items-center gap-2">
        <ReminderBell
          view={view}
          reminderSettings={reminderSettings}
          onNavigate={onNavigate}
        />
        <button
          onClick={onHelpOpen}
          className="p-2 rounded-full hover:bg-[#f0f4f8] transition-colors text-[#444651]"
          title="Help & Feedback"
        >
          <HelpCircle size={20} />
        </button>
        <button
          onClick={onSettingsOpen}
          className="p-2 rounded-full hover:bg-[#f0f4f8] transition-colors text-[#444651]"
        >
          <Settings size={20} />
        </button>
        <div className="w-10 h-10 rounded-full bg-[#d0e1fb] flex items-center justify-center border-2 border-[#dce1ff] shrink-0">
          <span className="text-sm font-bold text-[#00236f]">NH</span>
        </div>
      </div>
    </header>
  )
}
