// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { sendTelegramReport } from "../../../../../../lib/telegram"
import { generateReportPdf } from "../../../../../../lib/reportPdf"
import { findLatestReport, pdfDataFor } from "../../../../../../lib/reportStore"

export const dynamic = "force-dynamic"

// POST /api/reports/generate/[studentId]/telegram — resend approved report to Telegram
export async function POST(
    _req: Request,
    { params }: { params: Promise<{ studentId: string }> },
) {
    const { studentId } = await params
    const doc = await findLatestReport(studentId)
    if (!doc) return Response.json({ error: "Report not found" }, { status: 404 })

    const data = await pdfDataFor(doc, "full")
    const sentAt = doc.approvedAt ?? doc.generatedAt ?? new Date().toISOString()
    await sendTelegramReport(data.studentName, studentId, sentAt, generateReportPdf(data))

    return Response.json({ ok: true })
}
