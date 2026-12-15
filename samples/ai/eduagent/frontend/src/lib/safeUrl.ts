// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

const SEGMENT_RE = /^[\w.-]+$/
const WORKFLOW_PATH_RE = /^\/workflows\/[a-z0-9-]+$/
const ICON_PATH_RE = /^\/(correct|wrong|neutral)\.png$/
const TELEGRAM_TOKEN_RE = /^\d+:[\w-]+$/

/** Validates a value used as a single URL path segment; rejects anything outside an allow-list. */
export function safeSegment(value: string | number): string {
    const s = String(value)
    if (!SEGMENT_RE.test(s) || s === "." || s === "..") {
        throw new Error("Invalid identifier")
    }
    return s
}

/** Parses the configured gateway base URL, accepting only http(s). */
export function resolveGatewayUrl(raw: string | undefined): string {
    const url = new URL(raw ?? "http://localhost:8000")
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("AGENT_GATEWAY_URL must use http or https")
    }
    return url.origin
}

export function safeWorkflowPath(path: string): string {
    if (!WORKFLOW_PATH_RE.test(path)) throw new Error("Invalid workflow path")
    return path
}

export function safeIconPath(path: string): string {
    if (!ICON_PATH_RE.test(path)) throw new Error("Invalid icon path")
    return path
}

/** Builds a Telegram Bot API URL; returns null when the token is malformed. */
export function telegramUrl(token: string, method: "sendMessage" | "sendDocument" | "getUpdates"): string | null {
    return TELEGRAM_TOKEN_RE.test(token) ? `https://api.telegram.org/bot${token}/${method}` : null
}
