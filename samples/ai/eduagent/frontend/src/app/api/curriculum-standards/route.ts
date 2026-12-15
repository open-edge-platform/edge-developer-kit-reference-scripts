// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload } from "payload"
import config from "@payload-config"
import { readSubjectsConfig, type SubjectsConfig } from "../../../lib/subjectsConfig"
import type { CurriculumStandard } from "../../../lib/studentStorage"

export const dynamic = "force-dynamic"

/**
 * GET /api/curriculum-standards
 * Per subject: the teacher's own list (database) wins over the list in config/subjects.yml.
 * Subject-less entries are the general defaults for subjects with neither.
 */
export async function GET() {
  const cfg: SubjectsConfig = await readSubjectsConfig().catch((err) => {
    console.error("Could not read subjects config:", err)
    return { subjects: [], defaultStandards: [], subjectStandards: {} }
  })
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: "curriculum-standards",
    where: { subject: { exists: true } },
    limit: 10000,
  })

  const custom = new Map<string, CurriculumStandard[]>()
  for (const d of result.docs) {
    const subject = (d.subject ?? "").trim()
    if (!subject) continue
    const list = custom.get(subject) ?? []
    list.push({
      standardCode: d.standardCode,
      description: d.description ?? "",
      level: d.level ?? "",
      subject,
      source: "custom",
    })
    custom.set(subject, list)
  }

  const out: CurriculumStandard[] = cfg.defaultStandards.map((s) => ({ ...s, subject: "", source: "config" }))
  for (const subject of new Set([...Object.keys(cfg.subjectStandards), ...custom.keys()])) {
    const own = custom.get(subject) ?? (cfg.subjectStandards[subject] ?? []).map((s) => ({ ...s, source: "config" as const }))
    out.push(...own)
  }
  return Response.json(out)
}

/** PUT /api/curriculum-standards — replaces one subject's own standards ({ subject, standards }) */
export async function PUT(request: Request) {
  const body = (await request.json()) as { subject?: string; standards?: CurriculumStandard[] }
  const subject = body.subject?.trim()
  if (!subject || !Array.isArray(body.standards)) {
    return Response.json({ error: "subject and standards are required" }, { status: 400 })
  }

  const seen = new Set<string>()
  const entries: { standardCode: string; description: string; level: string }[] = []
  for (const s of body.standards) {
    const standardCode = String(s.standardCode ?? "").trim()
    if (!standardCode) continue
    if (seen.has(standardCode)) {
      return Response.json({ error: `Duplicate standard code '${standardCode}'` }, { status: 400 })
    }
    seen.add(standardCode)
    entries.push({
      standardCode,
      description: String(s.description ?? "").trim(),
      level: String(s.level ?? "").trim(),
    })
  }

  const payload = await getPayload({ config })
  await payload.delete({ collection: "curriculum-standards", where: { subject: { equals: subject } } })
  for (const entry of entries) {
    await payload.create({ collection: "curriculum-standards", data: { ...entry, subject } })
  }
  return Response.json({ ok: true, count: entries.length })
}
