// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, type ReactNode } from "react"
import { Check } from "lucide-react"
import { useSubjects } from "../../lib/useSubjects"

export const LEVELS = ["L1", "L2", "L3", "L4", "L5", "L6"]
export const TERMS = ["Term 1", "Term 2"]

export const sameTerm = (a: { term?: string }, term: string) =>
  a.term === term || (!a.term && term === "Term 1")

export function levelNum(level: string): number {
  const m = level.match(/\d+/)
  return m ? parseInt(m[0], 10) : 0
}

/** Solid level colour shared by every level button/badge in the entry tab. */
export function levelColorCls(level: string): string {
  const n = levelNum(level)
  if (n <= 2) return "bg-[#ba1a1a] text-white"
  if (n === 3) return "bg-[#f59e0b] text-white"
  return "bg-[#00236f] text-white"
}

interface EntryCardProps {
  title: string
  description: ReactNode
  badge?: string
  subject: string
  onSubjectChange: (v: string) => void
  term: string
  onTermChange: (v: string) => void
  /** Mode-specific controls rendered after Subject and Term */
  controls?: ReactNode
  /** Right-aligned status and action buttons */
  actions?: ReactNode
  flash?: string
  children: ReactNode
}

/** Common card layout (header, Subject/Term toolbar, flash, body) for every entry mode. */
export function EntryCard({
  title,
  description,
  badge,
  subject,
  onSubjectChange,
  term,
  onTermChange,
  controls,
  actions,
  flash,
  children,
}: EntryCardProps) {
  const { subjects, loaded } = useSubjects()

  // Fall back to the first configured subject when the current one isn't in the list
  useEffect(() => {
    if (loaded && subjects.length > 0 && !subjects.includes(subject)) {
      onSubjectChange(subjects[0])
    }
  }, [loaded, subjects, subject, onSubjectChange])

  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm flex flex-col overflow-hidden">
      <div className="p-4 border-b border-[#c5c5d3] bg-[#f0f4ff]">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="font-semibold text-[#00236f] text-sm">{title}</h3>
          {badge && (
            <span className="text-[10px] bg-[#dce1ff] text-[#264191] px-1.5 py-0.5 rounded font-semibold">
              {badge}
            </span>
          )}
        </div>
        <p className="text-xs text-[#505f76] mt-0.5">{description}</p>
      </div>
      <div className="p-4 border-b border-[#eaeef2] flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-[#444651]">
          Subject
          <select
            value={subject}
            onChange={(e) => onSubjectChange(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#c5c5d3] text-sm text-[#171c1f] bg-white focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] outline-none"
          >
            {!subject && <option value="">Select a subject…</option>}
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-[#444651]">
          Term
          <select
            value={term}
            onChange={(e) => onTermChange(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#c5c5d3] text-sm text-[#171c1f] bg-white focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] outline-none"
          >
            {TERMS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        {controls}
        {actions && <div className="ml-auto flex items-center gap-3">{actions}</div>}
      </div>
      {flash && (
        <p className="px-4 pt-3 text-xs font-semibold text-[#00236f] flex items-center gap-1">
          <Check size={12} />
          {flash}
        </p>
      )}
      {children}
    </div>
  )
}
