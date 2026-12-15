// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { loadAssistantSettings } from "../../../lib/assistantSettings"

export const dynamic = "force-dynamic"

/** GET /api/assistant-settings — read-only; settings are defined in the backend SKILL.md files */
export async function GET() {
  return Response.json(await loadAssistantSettings())
}
