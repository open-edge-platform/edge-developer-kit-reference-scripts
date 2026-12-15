// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { telegramUrl } from "./safeUrl"

/** Send a plain-text message to the teacher's Telegram chat; returns false when not configured. */
export async function sendTelegramText(text: string): Promise<boolean> {
    const token = process.env.TELEGRAM_BOT_TOKEN
    const chatId = process.env.TELEGRAM_CHAT_ID
    if (!token || !chatId) return false
    const url = telegramUrl(token, "sendMessage")
    if (!url) return false
    const res = await fetch(
        new Request(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, text }),
        }),
    ).catch(() => null)
    return Boolean(res?.ok)
}

// Sends the report as a PDF document attachment.
export async function sendTelegramReport(
    studentName: string,
    studentId: string,
    approvedAt: string,
    pdfBuffer: Buffer,
) {
    const token = process.env.TELEGRAM_BOT_TOKEN
    const chatId = process.env.TELEGRAM_CHAT_ID
    if (!token || !chatId) return
    const url = telegramUrl(token, "sendDocument")
    if (!url) return

    const approvedStr = new Date(approvedAt).toLocaleString("en-US", {
        month: "long", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
    })
    const caption = `✅ *Report Approved*\n👤 *${studentName}* (${studentId})\n🕐 ${approvedStr}`

    const form = new FormData()
    form.append("chat_id", chatId)
    form.append("caption", caption)
    form.append("parse_mode", "Markdown")
    form.append("document", new Blob([new Uint8Array(pdfBuffer)], { type: "application/pdf" }), `report_${studentId}.pdf`)

    await fetch(new Request(url, { method: "POST", body: form })).catch(() => { /* non-critical */ })
}
