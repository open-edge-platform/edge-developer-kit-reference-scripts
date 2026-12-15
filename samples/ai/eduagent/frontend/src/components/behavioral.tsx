// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect, useRef } from "react"
import { Save, Check, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react"
import {
  loadStudents,
  loadAllWeeklyRatings,
  saveWeekRatings,
} from "../lib/studentStorage"
import { sanitizeInsightText } from "../lib/insightText"

import ClassInsightPanel from "./behavioral/ClassInsightPanel"
import { getWeekKey, shiftWeek } from "./behavioral/helpers"
import StudentRatingsTable from "./behavioral/StudentRatingsTable"
import type { BehavioralStudent, Category, StudentRatings } from "./behavioral/types"
import WeekSelector from "./behavioral/WeekSelector"

export default function BehavioralView() {
  const [students, setStudents] = useState<BehavioralStudent[]>([])
  const [weekKey, setWeekKey] = useState(getWeekKey(new Date()))
  const [saved, setSaved] = useState(false)
  const [classInsight, setClassInsight] = useState<string | null>(null)
  const [insightLoading, setInsightLoading] = useState(false)
  const [insightGeneratedAt, setInsightGeneratedAt] = useState<string | null>(
    null,
  )
  const [insightOpen, setInsightOpen] = useState(true)
  const [autoSaving, setAutoSaving] = useState(false)
  const isDirtyRef = useRef(false)
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cleanInsight = (insight: string | null) =>
    insight ? sanitizeInsightText(insight) : null

  const generateInsight = async () => {
    setInsightLoading(true)
    try {
      const res = await fetch("/api/insights/behavioral", { method: "POST" })
      const data = (await res.json()) as {
        insight: string
        generatedAt: string
      }
      setClassInsight(cleanInsight(data.insight))
      setInsightGeneratedAt(data.generatedAt)
    } catch {
      /* non-critical */
    } finally {
      setInsightLoading(false)
    }
  }

  useEffect(() => {
    const load = async () => {
      isDirtyRef.current = false
      const [stored, allRatings] = await Promise.all([
        loadStudents(),
        loadAllWeeklyRatings(),
      ])
      const weekRatings = allRatings[weekKey] ?? {}
      // Unrated students default to their most recent earlier week's ratings
      const earlierWeeks = Object.keys(allRatings)
        .filter((k) => k < weekKey)
        .sort()
        .reverse()
      const previousRatings = (studentId: string) => {
        for (const k of earlierWeeks) {
          const r = allRatings[k]?.[studentId]
          if (r) return r
        }
        return undefined
      }
      setStudents(
        stored.map((s) => ({
          id: s.id,
          numericId: s.id.replace(/\D/g, ""),
          name: s.fullName,
          ratings: weekRatings[s.id] ??
            previousRatings(s.id) ?? {
              participation: 2,
              collaboration: 2,
              discipline: 2,
              responsibility: 2,
            },
        })),
      )
      setSaved(false)
      // Load or auto-generate class insight on first load
      if (weekKey === getWeekKey(new Date()) && stored.length > 0) {
        try {
          const res = await fetch("/api/insights/behavioral")
          const data = (await res.json()) as {
            insight: string | null
            generatedAt: string | null
          }
          if (data.insight) {
            setClassInsight(cleanInsight(data.insight))
            setInsightGeneratedAt(data.generatedAt)
          } else {
            await generateInsight()
          }
        } catch {
          /* non-critical */
        }
      }
    }
    load()
  }, [weekKey])

  const updateRating = (
    studentId: string,
    category: Category,
    value: number,
  ) => {
    isDirtyRef.current = true
    setStudents((prev) =>
      prev.map((s) =>
        s.id === studentId
          ? { ...s, ratings: { ...s.ratings, [category]: value } }
          : s,
      ),
    )
    setSaved(false)
  }

  useEffect(() => {
    if (!isDirtyRef.current) return

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)

    autoSaveTimerRef.current = setTimeout(async () => {
      const ratingsMap: Record<string, StudentRatings> = {}
      students.forEach((s) => {
        ratingsMap[s.id] = s.ratings
      })
      setAutoSaving(true)
      await saveWeekRatings(weekKey, ratingsMap)
      isDirtyRef.current = false
      setAutoSaving(false)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    }, 1500)

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    }
  }, [students, weekKey])

  const handleSaveAll = async () => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    isDirtyRef.current = false
    const ratingsMap: Record<string, StudentRatings> = {}
    students.forEach((s) => {
      ratingsMap[s.id] = s.ratings
    })
    await saveWeekRatings(weekKey, ratingsMap)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
    // Regenerate insight after saving new ratings
    generateInsight()
  }

  return (
    <div className="p-6 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-[#171c1f] mb-1">
            Behavioral Entry
          </h2>
          <p className="text-base text-[#444651]">
            Rate weekly behavior across participation, collaboration,
            discipline, and responsibility.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <WeekSelector
            weekKey={weekKey}
            onShiftWeek={(delta) => setWeekKey((k) => shiftWeek(k, delta))}
          />
          <button
            onClick={handleSaveAll}
            className={`flex items-center gap-1 px-6 py-2 rounded-lg text-xs font-semibold shadow-sm transition-all ${saved ? "bg-green-600 text-white" : autoSaving ? "bg-[#3a5a9f] text-white" : "bg-[#00236f] text-white hover:opacity-90"}`}
          >
            {saved ? (
              <Check size={18} />
            ) : autoSaving ? (
              <RefreshCw size={18} className="animate-spin" />
            ) : (
              <Save size={18} />
            )}
            {saved ? "Saved!" : autoSaving ? "Saving…" : "Save All"}
          </button>
        </div>
      </div>

      {/* AI Behavioral Insight */}
      <ClassInsightPanel
        insight={classInsight}
        loading={insightLoading}
        generatedAt={insightGeneratedAt}
        open={insightOpen}
        onToggleOpen={() => setInsightOpen((v) => !v)}
        onRegenerate={generateInsight}
      />

      <StudentRatingsTable students={students} onUpdateRating={updateRating} />

      <div className="flex justify-between items-center mt-4 text-[#444651]">
        <span className="text-sm">
          Showing {students.length} student{students.length !== 1 ? "s" : ""}
        </span>
        <div className="flex gap-2">
          <button
            className="p-1 bg-[#eaeef2] rounded hover:bg-[#dfe3e7] transition-colors disabled:opacity-50"
            disabled
          >
            <ChevronLeft size={20} className="text-[#757682]" />
          </button>
          <button className="p-1 bg-[#eaeef2] rounded hover:bg-[#dfe3e7] transition-colors">
            <ChevronRight size={20} />
          </button>
        </div>
      </div>
    </div>
  )
}
