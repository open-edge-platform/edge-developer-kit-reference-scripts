// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import {
  LayoutDashboard,
  Users,
  Brain,
  CalendarDays,
  CloudUpload,
  BarChart2,
  ClipboardList,
  MessageSquare,
  HelpCircle,
  LogOut,
  PenLine,
  Bot,
  ChevronDown,
  Sparkles,
  type LucideIcon,
} from "lucide-react"
import type { View } from "./types"
import { useAssistants } from "../assistants/useAssistants"

const NAV_ITEMS: { icon: LucideIcon; label: string; view: View | null }[] = [
  { icon: LayoutDashboard, label: "Class Overview", view: "dashboard" },
  { icon: Sparkles, label: "My Assistants", view: "assistants" },
  { icon: Users, label: "Students", view: "students" },
  { icon: CloudUpload, label: "Data Hub", view: "data-hub" },
  { icon: CalendarDays, label: "Attendance", view: "attendance" },
  { icon: Brain, label: "Behavioral", view: "behavioral" },
  { icon: BarChart2, label: "Mastery Engine", view: "mastery" },
  { icon: PenLine, label: "Exam Marker", view: "exam-marker" },
  { icon: ClipboardList, label: "Reports", view: "reports" },
  { icon: MessageSquare, label: "Ask EduAgent", view: "chatbot" },
]

export default function Sidebar({
  mobileMenuOpen,
  view,
  onNavigate,
  agentsExpanded,
  onToggleAgents,
  onHelpOpen,
  onLogout,
  loggingOut,
}: {
  mobileMenuOpen: boolean
  view: View
  onNavigate: (v: View) => void
  agentsExpanded: boolean
  onToggleAgents: () => void
  onHelpOpen: () => void
  onLogout: () => void
  loggingOut: boolean
}) {
  const { assistants, online, reviewCount } = useAssistants()

  return (
    <nav
      className={`${mobileMenuOpen ? "flex" : "hidden"} md:flex flex-col h-screen w-64 fixed left-0 top-0 py-6 bg-[#eaeef2] text-[#00236f] border-r border-[#c5c5d3] z-40`}
    >
      {/* Logo */}
      <div className="px-4 mb-8 flex items-center gap-4">
        <div className="w-10 h-10 rounded-full bg-[#d0e1fb] flex items-center justify-center border-2 border-[#dce1ff] shrink-0">
          <span className="text-sm font-bold text-[#00236f]">+</span>
        </div>
        <h2 className="text-lg font-semibold text-[#00236f] truncate">
          School Name
        </h2>
      </div>

      {/* Nav Items */}
      <div className="flex-1 overflow-y-auto px-4 flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.label}
            onClick={() => {
              if (item.view) onNavigate(item.view)
            }}
            disabled={!item.view}
            className={`flex items-center gap-4 px-4 py-2 rounded-lg transition-all duration-200 w-full text-left ${
              view === item.view || (item.view === "attendance" && view === "take-attendance")
                ? "bg-[#d0e1fb] text-[#00236f] font-semibold scale-95"
                : item.view
                  ? "text-[#444651] hover:bg-[#dfe3e7]"
                  : "text-[#c5c5d3] cursor-not-allowed"
            }`}
          >
            <item.icon size={18} />
            <span className="text-xs font-semibold tracking-wider">
              {item.label}
            </span>
            {item.view === "assistants" && reviewCount > 0 && (
              <span
                className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-[#ba1a1a] text-white text-[10px] font-bold flex items-center justify-center"
                title={`${reviewCount} item${reviewCount === 1 ? "" : "s"} need your review`}
              >
                {reviewCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Bottom Links */}
      <div className="mt-auto px-4 pt-4 border-t border-[#c5c5d3] flex flex-col gap-1">
        {/* Multi-agent system status */}
        <div className="mb-1">
          <button
            onClick={onToggleAgents}
            className="flex items-center gap-3 px-3 py-2 w-full rounded-lg bg-[#d0e1fb]/50 hover:bg-[#d0e1fb]/80 transition-colors"
          >
            <Bot size={14} className="text-[#00236f] shrink-0" />
            <div className="flex-1 min-w-0 text-left">
              <p className="text-[13px] font-bold text-[#00236f] leading-tight">
                Assistant Status
              </p>
              <p className="text-[11px] text-[#505f76]">
                {online === false ? "Offline" : `${assistants.length} assistants ready`}
              </p>
            </div>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${online === false ? "bg-[#ba1a1a]" : "bg-[#2e7d32]"}`}
              title={online === false ? "Backend gateway unreachable" : "All assistants available"}
            />
            <ChevronDown
              size={14}
              className={`text-[#00236f] shrink-0 transition-transform duration-200 ${
                agentsExpanded ? "rotate-180" : ""
              }`}
            />
          </button>
          {agentsExpanded && (
            <div className="mt-1 px-3 py-2 rounded-lg bg-[#d0e1fb]/30 flex flex-col gap-1.5">
              {assistants.map((a) => (
                <div key={a.name} className="flex items-center gap-2">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${online === false ? "bg-[#ba1a1a]" : "bg-[#2e7d32]"}`}
                  />
                  <span className="text-[11px] text-[#505f76]">{a.title}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault()
            onHelpOpen()
          }}
          className="flex items-center gap-4 px-4 py-2 text-[#444651] hover:bg-[#dfe3e7] transition-all duration-200 rounded-lg"
        >
          <HelpCircle size={20} />
          <span className="text-xs font-semibold tracking-wider">
            Help Center
          </span>
        </a>
        <button
          onClick={onLogout}
          disabled={loggingOut}
          className="flex items-center gap-4 px-4 py-2 text-[#444651] hover:bg-[#dfe3e7] transition-all duration-200 rounded-lg w-full text-left disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <LogOut size={20} />
          <span className="text-xs font-semibold tracking-wider">
            {loggingOut ? "Logging out..." : "Log Out"}
          </span>
        </button>
      </div>
    </nav>
  )
}
