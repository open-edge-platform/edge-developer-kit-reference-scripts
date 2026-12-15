// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { telegramUrl } from "../../../../lib/safeUrl"

export const dynamic = "force-dynamic"

// GET /api/telegram/setup
// Calls getUpdates so you can discover the chat_id to put in TELEGRAM_CHAT_ID.
// Send any message to your bot on Telegram first, then open this URL.
export async function GET() {
    const token = process.env.TELEGRAM_BOT_TOKEN
    if (!token) {
        return Response.json({ error: "TELEGRAM_BOT_TOKEN is not set in .env.local" }, { status: 500 })
    }

    const url = telegramUrl(token, "getUpdates")
    if (!url) {
        return Response.json({ error: "TELEGRAM_BOT_TOKEN has an invalid format" }, { status: 500 })
    }

    const res = await fetch(new Request(url))
    if (!res.ok) {
        const text = await res.text()
        return Response.json({ error: text }, { status: res.status })
    }

    const data = (await res.json()) as {
        ok: boolean
        result: { message?: { chat: { id: number; first_name?: string; username?: string } } }[]
    }

    const chats = data.result
        .map((u) => u.message?.chat)
        .filter(Boolean)
        .map((c) => ({ id: c!.id, first_name: c!.first_name, username: c!.username }))

    return Response.json({
        instruction: "Copy one of the id values below into TELEGRAM_CHAT_ID in .env.local, then restart the server.",
        chats,
        raw: data.result,
    })
}
