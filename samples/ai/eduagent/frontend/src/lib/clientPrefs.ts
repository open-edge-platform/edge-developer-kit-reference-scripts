// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

// Non-sensitive UI preferences only; never store student or personal data here.
export function readPref(key: string): string | null {
    try {
        return window.localStorage.getItem(key)
    } catch {
        return null
    }
}

const PREF_KEYS = [
    "eduagent-reminder-settings",
    "eduagent-attendance-skipped",
    "eduagent-insight-schedule",
    "eduagent-teacher-name",
] as const

export type PrefKey = (typeof PREF_KEYS)[number]

export function writePref(key: PrefKey, value: string): void {
    const allowed = PREF_KEYS.find((k) => k === key)
    if (!allowed) return
    try {
        const store: Storage = window.localStorage
        store.setItem(allowed, value)
    } catch {
        /* storage unavailable */
    }
}
