// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect, useCallback } from "react"
import {
  PieChart,
  AlertTriangle,
  Target,
  BarChart2,
  ClipboardList,
} from "lucide-react"
import {
  loadMasteryAssessments,
  loadStandardRecords,
  loadCurriculumStandards,
  computeMastery,
  type StudentMasteryResult,
  type CurriculumStandard,
  type MasteryAssessment,
  type StandardRecord,
} from "../lib/studentStorage"
import { sanitizeInsightText } from "../lib/insightText"

import DataEntryPanel from "./mastery/DataEntryPanel"
import ClassInsightPanel from "./mastery/ClassInsightPanel"
import { deduplicateByLatestTerm } from "./mastery/helpers"
import KpiCard from "./mastery/KpiCard"
import MasteryTable from "./mastery/MasteryTable"

export default function MasteryView() {
  const [activeTab, setActiveTab] = useState<"analysis" | "entry">("analysis")
  const [results, setResults] = useState<StudentMasteryResult[]>([])
  const [rawAssessments, setRawAssessments] = useState<MasteryAssessment[]>([])
  const [standards, setStandards] = useState<CurriculumStandard[]>([])
  const [standardRecords, setStandardRecords] = useState<StandardRecord[]>([])
  const [searchQuery, setSearchQuery] = useState("")
  const [subjectFilter, setSubjectFilter] = useState("All")
  const [termFilter, setTermFilter] = useState("All")
  const [classInsight, setClassInsight] = useState<string | null>(null)
  const [insightLoading, setInsightLoading] = useState(false)
  const [insightGeneratedAt, setInsightGeneratedAt] = useState<string | null>(
    null,
  )
  const [insightOpen, setInsightOpen] = useState(true)

  const cleanInsight = (insight: string | null) =>
    insight ? sanitizeInsightText(insight) : null

  const generateInsight = async () => {
    setInsightLoading(true)
    try {
      const res = await fetch("/api/insights/mastery", { method: "POST" })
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

  const refreshResults = useCallback(async () => {
    const [assessments, curriculumStandards, records] = await Promise.all([
      loadMasteryAssessments(),
      loadCurriculumStandards(),
      loadStandardRecords(),
    ])
    setStandards(curriculumStandards)
    setStandardRecords(records)
    setRawAssessments(assessments)
    // Load or auto-generate class mastery insight
    if (assessments.length > 0) {
      try {
        const res = await fetch("/api/insights/mastery")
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    refreshResults()
  }, [refreshResults])

  const reloadStandards = useCallback(async () => {
    setStandards(await loadCurriculumStandards())
  }, [])

  // Recompute mastery whenever assessments or term filter changes
  useEffect(() => {
    const toAnalyze =
      termFilter === "All"
        ? deduplicateByLatestTerm(rawAssessments)
        : rawAssessments.filter((a) => (a.term || "Term 1") === termFilter)
    setResults(computeMastery(toAnalyze, standards, standardRecords))
  }, [rawAssessments, termFilter, standards, standardRecords])

  const subjects = [
    "All",
    ...Array.from(new Set(results.map((r) => r.subject))),
  ]

  const availableTerms: string[] = [
    "All",
    ...Array.from(
      new Set(rawAssessments.map((a) => a.term || "Term 1")),
    ).sort(),
  ]

  const filtered = results.filter((r) => {
    const matchSearch =
      r.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.studentId.toLowerCase().includes(searchQuery.toLowerCase())
    const matchSubject = subjectFilter === "All" || r.subject === subjectFilter
    return matchSearch && matchSubject
  })

  // Stats
  const masteryRateStudents = results.filter((r) =>   r.achievedLevelNum >= 4).length
  const masteryRate =
    results.length > 0
      ? Math.round((masteryRateStudents / results.length) * 100)
      : null
    const atRiskCount = results.filter((r) => r.achievedLevelNum <= 2).length
    const avgLevel =
    results.length > 0
      ? (
            results.reduce((s, r) => s + r.achievedLevelNum, 0) / results.length
        ).toFixed(1)
      : null

  return (
    <div className="p-6 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#171c1f] mb-1">
            Mastery Analysis Engine
          </h2>
          <p className="text-base text-[#444651]">
            Standard ladder mapping — Mastered, Next Target, and Not Yet Achieved per
            student.
          </p>
        </div>
        {/* Tab switcher */}
        <div className="flex items-center bg-[#eaeef2] rounded-lg p-1 gap-1 self-start sm:self-auto">
          <button
            onClick={() => setActiveTab("analysis")}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-md text-sm font-semibold transition-colors ${
              activeTab === "analysis"
                ? "bg-white text-[#00236f] shadow-sm"
                : "text-[#505f76] hover:text-[#171c1f]"
            }`}
          >
            <BarChart2 size={14} />
            Analysis
          </button>
          <button
            onClick={() => setActiveTab("entry")}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-md text-sm font-semibold transition-colors ${
              activeTab === "entry"
                ? "bg-white text-[#00236f] shadow-sm"
                : "text-[#505f76] hover:text-[#171c1f]"
            }`}
          >
            <ClipboardList size={14} />
            Data Entry
          </button>
        </div>
      </div>

      {activeTab === "entry" && (
        <DataEntryPanel
          standards={standards}
          onSaved={refreshResults}
          onStandardsSaved={reloadStandards}
        />
      )}

      {/* KPI cards + table */}
      {activeTab === "analysis" && (
        <>
          {/* AI Mastery Insight */}
          <ClassInsightPanel
            insight={classInsight}
            loading={insightLoading}
            generatedAt={insightGeneratedAt}
            open={insightOpen}
            onToggleOpen={() => setInsightOpen((v) => !v)}
            onRegenerate={generateInsight}
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <KpiCard
              label="Cohort Mastery (L4+)"
              value={masteryRate !== null ? `${masteryRate}%` : "-"}
              sub="of students"
              icon={PieChart}
              iconColor="text-[#505f76]"
            />
            <KpiCard
              label="Critical Risk (L1/L2)"
              value={results.length > 0 ? atRiskCount : "-"}
              sub="students"
              icon={AlertTriangle}
              iconColor="text-[#ba1a1a]"
              valueColor={atRiskCount > 0 ? "text-[#ba1a1a]" : "text-[#171c1f]"}
              accent={atRiskCount > 0 ? "border-l-4 border-l-[#ba1a1a]" : ""}
            />
            <KpiCard
              label="              Class Average Level"
                            value={avgLevel !== null ? `L${avgLevel}` : "-"}
              sub="mean level"
              icon={Target}
              iconColor="text-[#00236f]"
            />
          </div>

          <MasteryTable
            filtered={filtered}
            totalResultsCount={results.length}
            subjects={subjects}
            subjectFilter={subjectFilter}
            onSubjectFilterChange={setSubjectFilter}
            availableTerms={availableTerms}
            termFilter={termFilter}
            onTermFilterChange={setTermFilter}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
          />
        </>
      )}
    </div>
  )
}
