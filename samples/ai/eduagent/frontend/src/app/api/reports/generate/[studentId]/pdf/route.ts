// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { generateReportPdf } from "../../../../../../lib/reportPdf"
import { findLatestReport, pdfDataFor } from "../../../../../../lib/reportStore"

export const dynamic = "force-dynamic"

// GET /api/reports/generate/[studentId]/pdf?view=parent|full
//   parent — the plain-language pages for families
//   full   — parent pages plus the teacher view and evidence appendix
export async function GET(
    req: Request,
    { params }: { params: Promise<{ studentId: string }> },
) {
    const { studentId } = await params
    const view = new URL(req.url).searchParams.get("view") === "full" ? "full" : "parent"
    const doc = await findLatestReport(studentId)
    if (!doc) return Response.json({ error: "Report not found" }, { status: 404 })

    const pdf = generateReportPdf(await pdfDataFor(doc, view))
    const filename = `report_${studentId.replace(/[^\w-]/g, "_")}_${view}.pdf`
    return new Response(new Uint8Array(pdf), {
        headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="${filename}"`,
            "Cache-Control": "no-store",
        },
    })
}
