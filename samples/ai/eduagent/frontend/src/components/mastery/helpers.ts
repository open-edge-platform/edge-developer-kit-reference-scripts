// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { MasteryAssessment } from "../../lib/studentStorage"

export function levelColor(level: number): string {
  if (level <= 2) return "bg-[#ffdad6] text-[#93000a]"
  if (level === 3) return "bg-[#ffedd5] text-[#9a3412]"
  if (level === 4) return "bg-[#eaeef2] text-[#171c1f]"
  return "bg-[#dce1ff] text-[#264191]"
}

/** For the "All" term filter: keep the latest term per student-subject pair. */
export function deduplicateByLatestTerm(
  assessments: MasteryAssessment[],
): MasteryAssessment[] {
  const groups = new Map<string, MasteryAssessment[]>()
  for (const a of assessments) {
    const key = `${a.studentId}||${a.subject}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(a)
  }
  const result: MasteryAssessment[] = []
  for (const entries of groups.values()) {
    const terms = [...new Set(entries.map((a) => a.term || "Term 1"))].sort()
    const latestTerm = terms[terms.length - 1]
    result.push(...entries.filter((a) => (a.term || "Term 1") === latestTerm))
  }
  return result
}
