// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { getPayload, type Where } from "payload"
import config from "@payload-config"
import { GatewayError, generateInsight, type InsightDomain } from "./assistants"

// Shared GET/POST handlers for the /api/insights/* routes.

type StudentParams = { params: Promise<{ studentId: string }> }

const COLLECTION = {
  attendance: "attendance-insights",
  behavioral: "behavioral-insights",
  mastery: "mastery-insights",
  holistic: "correlation-insights",
} as const

async function latest(domain: InsightDomain, studentId?: string) {
  const where: Where =
    domain === "holistic"
      ? { studentId: { equals: studentId ?? "" } }
      : studentId
        ? { and: [{ type: { equals: "student" } }, { studentId: { equals: studentId } }] }
        : { type: { equals: "class" } }
  const payload = await getPayload({ config })
  const result = await payload.find({ collection: COLLECTION[domain], where, sort: "-generatedAt", limit: 1 })
  if (!result.docs.length) return Response.json({ insight: null })
  const doc = result.docs[0] as unknown as { insight: string; generatedAt: string }
  return Response.json({ insight: doc.insight, generatedAt: doc.generatedAt })
}

async function generate(domain: InsightDomain, studentId?: string) {
  try {
    return Response.json(await generateInsight(domain, studentId))
  } catch (err) {
    const status = err instanceof GatewayError ? err.status : 500
    const msg = err instanceof Error ? err.message : String(err)
    return Response.json({ error: msg, insight: null }, { status })
  }
}

export function classInsightHandlers(domain: Exclude<InsightDomain, "holistic">) {
  return {
    GET: async () => latest(domain),
    POST: async () => generate(domain),
  }
}

export function studentInsightHandlers(domain: InsightDomain) {
  return {
    GET: async (_req: Request, { params }: StudentParams) => latest(domain, (await params).studentId),
    POST: async (_req: Request, { params }: StudentParams) => generate(domain, (await params).studentId),
  }
}
