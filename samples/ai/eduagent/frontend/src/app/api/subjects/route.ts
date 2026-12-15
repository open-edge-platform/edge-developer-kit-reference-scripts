// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { readSubjectsConfig } from "../../../lib/subjectsConfig"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const { subjects } = await readSubjectsConfig()
    return Response.json({ subjects })
  } catch (err) {
    console.error("Could not read subjects config:", err)
    return Response.json({ subjects: [], error: "Could not read subjects config" }, { status: 500 })
  }
}
