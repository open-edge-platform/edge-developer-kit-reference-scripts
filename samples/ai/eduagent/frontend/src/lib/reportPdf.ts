// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { jsPDF } from "jspdf"
import {
    LABELS,
    TONE_RGB,
    attendanceStatus,
    behaviourStatus,
    countEdits,
    fmtNum,
    masteryStatus,
    periodLabel,
    type Language,
    type ReportContent,
    type ReportEvidence,
    type Statement,
    type Tone,
} from "./reportEvidence"

export interface ReportPdfData {
    /** "parent": family pages only; "full": plus teacher view and evidence appendix */
    view: "parent" | "full"
    studentName: string
    studentId: string
    grade?: string | null
    classSection?: string | null
    status: "pending" | "approved"
    summaryText: string
    teacherNotes?: string | null
    generatedAt?: string | null
    approvedAt?: string | null
    approvedBy?: string | null
    attendanceRate?: number | null
    behaviorAvg?: number | null
    masteryLevel?: string | null
    evidence?: ReportEvidence | null
    content?: ReportContent | null
    aiDraft?: ReportContent | null
    evidenceHash?: string | null
    approvalHash?: string | null
    approvedWithIssues?: number | null
    model?: string | null
}

const NAVY: [number, number, number] = [0, 35, 111]
const INK: [number, number, number] = [23, 28, 31]
const MUTED: [number, number, number] = [68, 70, 81]
const FAINT: [number, number, number] = [117, 118, 130]
const LINE: [number, number, number] = [199, 197, 211]
const PANEL: [number, number, number] = [240, 244, 248]

// The built-in PDF fonts only cover Latin-1; map common Unicode punctuation.
function safe(text: string | null | undefined): string {
    return (text ?? "")
        .replace(/[\u201c\u201d\u201e]/g, '"')
        .replace(/[\u2018\u2019\u201a]/g, "'")
        .replace(/[\u2013\u2014\u2212]/g, "-")
        .replace(/\u2026/g, "...")
        .replace(/[\u2192\u21d2]/g, "->")
        .replace(/\u2265/g, ">=")
        .replace(/\u2264/g, "<=")
        .replace(/\u2022/g, "-")
        .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, "")
}

function fmtDate(iso: string | null | undefined, lang: Language, withTime = false): string {
    if (!iso) return "-"
    return new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    })
}

class Writer {
    doc = new jsPDF({ unit: "mm", format: "a4" })
    pageW = this.doc.internal.pageSize.getWidth()
    pageH = this.doc.internal.pageSize.getHeight()
    margin = 18
    contentW = this.pageW - this.margin * 2
    y = 20

    ensure(height: number) {
        if (this.y + height > this.pageH - 16) {
            this.doc.addPage()
            this.y = 20
        }
    }

    font(size: number, style: "normal" | "bold" | "italic" = "normal", color: [number, number, number] = INK) {
        this.doc.setFontSize(size)
        this.doc.setFont("helvetica", style)
        this.doc.setTextColor(...color)
    }

    para(text: string, opts: { size?: number; style?: "normal" | "bold" | "italic"; color?: [number, number, number]; indent?: number; gap?: number } = {}) {
        const size = opts.size ?? 10
        const indent = opts.indent ?? 0
        const lineH = size * 0.45
        this.font(size, opts.style ?? "normal", opts.color ?? INK)
        for (const line of this.doc.splitTextToSize(safe(text), this.contentW - indent) as string[]) {
            this.ensure(lineH)
            this.doc.text(line, this.margin + indent, this.y)
            this.y += lineH
        }
        this.y += opts.gap ?? 1.5
    }

    heading(label: string, color: [number, number, number] = NAVY) {
        this.ensure(14)
        this.y += 2
        this.font(11, "bold", color)
        this.doc.text(safe(label), this.margin, this.y)
        this.y += 1.8
        this.doc.setDrawColor(...LINE)
        this.doc.line(this.margin, this.y, this.pageW - this.margin, this.y)
        this.y += 5
    }

    list(items: string[], numbered = false, size = 10) {
        const lineH = size * 0.45
        items.forEach((item, i) => {
            this.font(size, "normal", INK)
            const lines = this.doc.splitTextToSize(safe(item), this.contentW - 7) as string[]
            this.ensure(lineH * Math.min(lines.length, 3))
            this.font(size, "bold", NAVY)
            this.doc.text(numbered ? `${i + 1}.` : "-", this.margin + 1, this.y)
            this.font(size, "normal", INK)
            for (const line of lines) {
                this.ensure(lineH)
                this.doc.text(line, this.margin + 7, this.y)
                this.y += lineH
            }
            this.y += 1.5
        })
    }

    dot(x: number, y: number, tone: Tone) {
        this.doc.setFillColor(...TONE_RGB[tone])
        this.doc.circle(x, y, 1.4, "F")
    }

    /** Fixed-width table; each cell wraps and the row grows to the tallest cell. */
    table(widths: number[], header: string[], rows: { cells: string[]; tone?: Tone }[], size = 8.5) {
        const lineH = size * 0.42
        const pad = 1.6
        const drawRow = (cells: string[], bold: boolean, tone?: Tone) => {
            this.font(size, bold ? "bold" : "normal", bold ? NAVY : INK)
            const wrapped = cells.map((c, i) => this.doc.splitTextToSize(safe(c), widths[i] - pad * 2 - (i === 1 && tone ? 4 : 0)) as string[])
            const h = Math.max(...wrapped.map((w) => w.length)) * lineH + pad * 2
            this.ensure(h)
            if (bold) {
                this.doc.setFillColor(...PANEL)
                this.doc.rect(this.margin, this.y, this.contentW, h, "F")
            }
            let x = this.margin
            wrapped.forEach((lines, i) => {
                let tx = x + pad
                if (i === 1 && tone) {
                    this.dot(x + pad + 1.4, this.y + pad + lineH * 0.6, tone)
                    tx += 4
                }
                lines.forEach((line, j) => this.doc.text(line, tx, this.y + pad + lineH * (j + 0.8)))
                x += widths[i]
            })
            this.y += h
            this.doc.setDrawColor(...LINE)
            this.doc.line(this.margin, this.y, this.pageW - this.margin, this.y)
        }
        drawRow(header, true)
        rows.forEach((r) => drawRow(r.cells, false, r.tone))
        this.y += 4
    }
}

function text(list: Statement[]): string[] {
    return list.map((s) => s.text.trim()).filter(Boolean)
}

function withRefs(s: Statement): string {
    return s.evidence.length ? `${s.text} [${s.evidence.join(", ")}]` : s.text
}

// ─── Parent pages ─────────────────────────────────────────────────────────────

function parentPages(w: Writer, data: ReportPdfData, ev: ReportEvidence, content: ReportContent) {
    const lang = content.language
    const L = LABELS[lang]
    const { doc } = w

    // Header bar
    doc.setFillColor(...NAVY)
    doc.rect(0, 0, w.pageW, 16, "F")
    w.font(11, "bold", [255, 255, 255])
    doc.text(safe(`EduAgent  -  ${L.title}`), w.margin, 10.5)
    w.font(9, "normal", [255, 255, 255])
    doc.text(safe(`${L.period}: ${periodLabel(ev.period, lang)}`), w.pageW - w.margin, 10.5, { align: "right" })
    w.y = 25

    if (data.status !== "approved") {
        doc.setFillColor(254, 226, 226)
        doc.rect(w.margin, w.y - 4, w.contentW, 7, "F")
        w.font(9, "bold", [153, 27, 27])
        doc.text(safe(L.draft), w.margin + 3, w.y + 0.6)
        w.y += 8
    }

    // Student
    w.font(17, "bold")
    doc.text(safe(data.studentName), w.margin, w.y + 2)
    w.y += 8
    const meta = [data.grade, data.classSection ? `${data.classSection}` : null, data.studentId].filter(Boolean).join("  \u00b7  ")
    w.para(meta, { size: 9.5, color: MUTED, gap: 3 })

    // Headline
    if (content.parent.headline.text.trim()) {
        w.font(11.5, "bold", NAVY)
        const lines = doc.splitTextToSize(safe(content.parent.headline.text), w.contentW - 10) as string[]
        const h = lines.length * 5.2 + 7
        w.ensure(h)
        doc.setFillColor(...PANEL)
        doc.roundedRect(w.margin, w.y, w.contentW, h, 2, 2, "F")
        doc.setFillColor(...NAVY)
        doc.rect(w.margin, w.y, 1.4, h, "F")
        w.font(11.5, "bold", NAVY)
        lines.forEach((line, i) => doc.text(line, w.margin + 6, w.y + 6 + i * 5.2))
        w.y += h + 4
    }

    // At a glance: attendance + behaviour cards
    w.heading(L.glance)
    const cardW = (w.contentW - 6) / 2
    const attLines: string[] = []
    let attTone: Tone = "none"
    let attStatus = "-"
    if (ev.attendance) {
        const st = attendanceStatus(ev.attendance.rate, lang)
        attTone = st.tone
        attStatus = st.label
        attLines.push(`${fmtNum(ev.attendance.rate)}%  \u00b7  ${L.daysAttended(ev.attendance.attended, ev.attendance.total)}`)
        if (ev.classComparison.attendanceRate != null) attLines.push(`${L.classAverage}: ${fmtNum(ev.classComparison.attendanceRate)}%`)
        if (ev.previous?.attendanceRate != null) attLines.push(`${L.lastReport}: ${fmtNum(ev.previous.attendanceRate)}%`)
    }
    const behLines: string[] = []
    let behTone: Tone = "none"
    let behStatus = "-"
    if (ev.behaviour) {
        const st = behaviourStatus(ev.behaviour.overall, lang)
        behTone = st.tone
        behStatus = st.label
        for (const [k, v] of Object.entries(ev.behaviour.categories))
            behLines.push(`${L.behaviourCats[k] ?? k}: ${behaviourStatus(v, lang).label}`)
    }
    const cardH = 19 + Math.max(attLines.length, behLines.length, 1) * 4
    w.ensure(cardH + 4)
    const cardTop = w.y
    const card = (x: number, title: string, tone: Tone, status: string, lines: string[]) => {
        doc.setDrawColor(...LINE)
        doc.roundedRect(x, cardTop, cardW, cardH, 2, 2, "S")
        w.font(8.5, "bold", MUTED)
        doc.text(safe(title.toUpperCase()), x + 4, cardTop + 6)
        w.dot(x + 5.4, cardTop + 12.3, tone)
        w.font(12, "bold", INK)
        doc.text(safe(status), x + 9, cardTop + 13.5)
        w.font(8.5, "normal", MUTED)
        lines.forEach((l, i) => doc.text(safe(l), x + 4, cardTop + 19.5 + i * 4))
    }
    card(w.margin, L.attendance, attTone, attStatus, attLines)
    card(w.margin + cardW + 6, L.behaviour, behTone, behStatus, behLines)
    w.y = cardTop + cardH + 6

    // Learning progress per subject
    if (ev.mastery.length) {
        w.heading(L.learning)
        const header = ["Subject", "Level", "What this means", L.nextStep]
        w.table(
            [34, 34, 56, w.contentW - 124],
            header,
            ev.mastery.map((s) => {
                const st = masteryStatus(s.level, lang)
                return {
                    tone: st.tone,
                    cells: [s.subject, st.label, st.meaning || "-", s.nextTarget?.description ?? "-"],
                }
            }),
            9,
        )
    }

    const sections: [string, string[], boolean][] = [
        [L.strengths, text(content.parent.strengths), false],
        [L.focus, text(content.parent.focus), false],
        [L.home, text(content.parent.home), true],
    ]
    for (const [title, items, numbered] of sections) {
        if (!items.length) continue
        w.heading(title)
        w.list(items, numbered)
    }

    if (data.teacherNotes?.trim()) {
        w.heading(L.teacherComment)
        w.para(data.teacherNotes, { style: "italic" })
    }

    // Approval + AI disclosure
    w.ensure(26)
    w.y += 3
    doc.setDrawColor(...LINE)
    doc.line(w.margin, w.y, w.pageW - w.margin, w.y)
    w.y += 5
    if (data.status === "approved")
        w.para(`${L.approvedBy} ${data.approvedBy ?? "-"} ${L.approvedOn} ${fmtDate(data.approvedAt, lang)}`, { size: 9.5, style: "bold" })
    w.para(L.aiNote, { size: 8.5, color: MUTED })
    w.para(L.contact, { size: 8.5, color: MUTED })
    if (data.approvalHash)
        w.para(`${L.verification}: ${data.approvalHash.slice(0, 12).toUpperCase()}`, { size: 8, color: FAINT })

    // Tear-off acknowledgement slip
    w.ensure(42)
    w.y += 4
    doc.setLineDashPattern([1.5, 1.5], 0)
    doc.line(w.margin, w.y, w.pageW - w.margin, w.y)
    doc.setLineDashPattern([], 0)
    w.y += 6
    w.font(10, "bold", NAVY)
    doc.text(safe(`${L.ack}  -  ${data.studentName}`), w.margin, w.y)
    w.y += 6
    w.para(`[  ]  ${L.ackLine}`, { size: 9.5 })
    w.y += 3
    w.font(9, "normal", MUTED)
    const half = w.contentW / 2
    doc.text(safe(`${L.signature}:`), w.margin, w.y)
    doc.line(w.margin + 22, w.y, w.margin + half - 6, w.y)
    doc.text(safe(`${L.date}:`), w.margin + half, w.y)
    doc.line(w.margin + half + 14, w.y, w.pageW - w.margin, w.y)
    w.y += 9
    doc.text(safe(`${L.comments}:`), w.margin, w.y)
    doc.line(w.margin + 32, w.y, w.pageW - w.margin, w.y)
    w.y += 8
    doc.line(w.margin, w.y, w.pageW - w.margin, w.y)
    w.y += 6
}

// ─── Teacher view + evidence appendix ────────────────────────────────────────

function evidencePages(w: Writer, data: ReportPdfData, ev: ReportEvidence, content: ReportContent) {
    const { doc } = w
    doc.addPage()
    doc.setFillColor(...NAVY)
    doc.rect(0, 0, w.pageW, 16, "F")
    w.font(11, "bold", [255, 255, 255])
    doc.text("Teacher view & evidence record", w.margin, 10.5)
    w.font(9, "normal", [255, 255, 255])
    doc.text(safe(`${data.studentName} (${data.studentId})`), w.pageW - w.margin, 10.5, { align: "right" })
    w.y = 26

    const riskTone: Tone = ev.risk.level === "High" ? "support" : ev.risk.level === "Watch" ? "watch" : "good"
    w.dot(w.margin + 1.5, w.y - 1.2, riskTone)
    w.font(11, "bold")
    doc.text(safe(`Risk flag: ${ev.risk.level}`), w.margin + 5, w.y)
    w.y += 5
    if (ev.risk.reasons.length) w.list(ev.risk.reasons.map(withRefs), false, 9)
    w.para("Rule-based, using the early-warning thresholds in Assistant settings.", { size: 8, color: FAINT, gap: 3 })

    const t = content.teacher
    w.heading("Summary")
    w.para(withRefs(t.summary), { size: 9.5 })
    const sections: [string, string[]][] = [
        ["Strengths", t.strengths.filter((s) => s.text.trim()).map(withRefs)],
        ["Concerns", t.concerns.filter((s) => s.text.trim()).map(withRefs)],
        ["Next steps", t.actions.filter((s) => s.text.trim()).map((a) => `(${a.owner}) ${withRefs(a)}`)],
    ]
    for (const [title, items] of sections) {
        if (!items.length) continue
        w.heading(title)
        w.list(items, false, 9.5)
    }

    w.heading("Evidence")
    w.para(
        `Data snapshot captured ${fmtDate(ev.capturedAt, "english", true)} for ${periodLabel(ev.period, "english")}. ` +
            "Bracketed IDs above refer to the rows below.",
        { size: 8.5, color: MUTED, gap: 2 },
    )
    w.table(
        [32, 44, 38, w.contentW - 114],
        ["ID", "Item", "Value", "Detail / source"],
        ev.facts.map((f) => ({ cells: [f.id, f.label, f.value, [f.detail, f.source].filter(Boolean).join(" - ")] })),
        8,
    )

    w.heading("Audit trail")
    const edits = countEdits(data.aiDraft ?? null, content)
    const rows: [string, string][] = [
        ["Status", data.status === "approved" ? "Approved" : "Draft (pending review)"],
        ["Generated", fmtDate(data.generatedAt, "english", true)],
        ["Approved", data.approvedAt ? `${fmtDate(data.approvedAt, "english", true)} by ${data.approvedBy ?? "-"}` : "-"],
        ["Teacher edits", `${edits.edited} of ${edits.total} statements changed from the AI draft`],
        ["Unresolved checks", data.approvedWithIssues ? `${data.approvedWithIssues} accepted by the teacher at approval` : "None"],
        ["Drafting model", data.model ?? "-"],
        ["Evidence SHA-256", data.evidenceHash ?? "-"],
        ["Approval SHA-256", data.approvalHash ?? "-"],
    ]
    w.table(
        [38, w.contentW - 38],
        ["Item", "Value"],
        rows.map(([k, v]) => ({ cells: [k, v] })),
        8,
    )
}

// ─── Reports created before evidence snapshots existed ──────────────────────

function legacyPages(w: Writer, data: ReportPdfData) {
    const { doc } = w
    doc.setFillColor(...NAVY)
    doc.rect(0, 0, w.pageW, 16, "F")
    w.font(10, "bold", [255, 255, 255])
    doc.text("EduAgent  -  Progress Report", w.margin, 10)
    w.y = 26
    w.font(16, "bold")
    doc.text(safe(data.studentName), w.margin, w.y)
    w.y += 7
    w.para([data.grade, data.classSection, `ID: ${data.studentId}`].filter(Boolean).join("  \u00b7  "), { size: 10, color: MUTED })
    if (data.approvedAt) w.para(`Approved: ${fmtDate(data.approvedAt, "english", true)}`, { size: 9, color: MUTED, gap: 4 })
    const stats: string[] = []
    if (data.attendanceRate != null) stats.push(`Attendance: ${data.attendanceRate}%`)
    if (data.behaviorAvg != null) stats.push(`Behaviour avg: ${data.behaviorAvg}/4`)
    if (data.masteryLevel) stats.push(`Mastery: ${data.masteryLevel}`)
    if (stats.length) w.para(stats.join("   |   "), { size: 9.5, style: "bold", color: NAVY, gap: 4 })
    w.heading("Summary")
    w.para(data.summaryText || "-")
    if (data.teacherNotes) {
        w.heading("Teacher notes")
        w.para(data.teacherNotes)
    }
}

export function generateReportPdf(data: ReportPdfData): Buffer {
    const w = new Writer()
    if (data.evidence && data.content) {
        parentPages(w, data, data.evidence, data.content)
        if (data.view === "full") evidencePages(w, data, data.evidence, data.content)
    } else {
        legacyPages(w, data)
    }

    const total = w.doc.getNumberOfPages()
    for (let i = 1; i <= total; i++) {
        w.doc.setPage(i)
        w.font(7.5, "normal", FAINT)
        const draft = data.status === "approved" ? "" : "DRAFT  \u00b7  "
        w.doc.text(safe(`${draft}EduAgent  \u00b7  ${data.studentName}  \u00b7  Page ${i} of ${total}`), w.margin, w.pageH - 8)
    }

    return Buffer.from(w.doc.output("arraybuffer") as ArrayBuffer)
}
