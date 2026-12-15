// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { readFile } from "node:fs/promises"
import path from "node:path"
import { parse } from "yaml"
import type { CurriculumStandard } from "./studentStorage"

// Repo-root config/subjects.yml (the frontend runs from frontend/); override with SUBJECTS_CONFIG_PATH
const CONFIG_PATH =
  process.env.SUBJECTS_CONFIG_PATH ?? path.resolve(process.cwd(), "..", "config", "subjects.yml")

export interface SubjectsConfig {
  subjects: string[]
  /** Standards for subjects that have none of their own */
  defaultStandards: CurriculumStandard[]
  /** Config-defined standards per subject (teacher edits in the database take precedence) */
  subjectStandards: Record<string, CurriculumStandard[]>
}

function parseStandards(raw: unknown, subject: string): CurriculumStandard[] {
  if (!Array.isArray(raw)) return []
  const out: CurriculumStandard[] = []
  for (const item of raw) {
    const e = (item ?? {}) as Record<string, unknown>
    const standardCode = String(e.code ?? e.standardCode ?? "").trim()
    if (!standardCode) continue
    out.push({
      standardCode,
      description: String(e.description ?? "").trim(),
      level: String(e.level ?? "").trim(),
      subject,
    })
  }
  return out
}

/** Reads config/subjects.yml. Subjects may be plain names or `{ name, standards }` objects. */
export async function readSubjectsConfig(): Promise<SubjectsConfig> {
  const parsed = parse(await readFile(CONFIG_PATH, "utf8")) as {
    subjects?: unknown
    default_standards?: unknown
  } | null

  const subjects: string[] = []
  const subjectStandards: Record<string, CurriculumStandard[]> = {}
  for (const entry of Array.isArray(parsed?.subjects) ? parsed.subjects : []) {
    const obj = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : null
    const name = String(obj ? (obj.name ?? "") : entry).trim()
    if (!name || subjects.includes(name)) continue
    subjects.push(name)
    const standards = obj ? parseStandards(obj.standards, name) : []
    if (standards.length > 0) subjectStandards[name] = standards
  }

  return {
    subjects,
    defaultStandards: parseStandards(parsed?.default_standards, ""),
    subjectStandards,
  }
}
