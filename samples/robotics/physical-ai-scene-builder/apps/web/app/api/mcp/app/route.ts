// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

import { mcpEnabled, pollAppTab } from '@/lib/mcp/bridge';
import { checkMcpOrigin } from '@/lib/mcp/http';

export const runtime = 'nodejs';

const pollSchema = z.object({
  tabId: z.string().uuid(),
  /** The tab is visible and focused, so agent navigation should go to it. */
  active: z.boolean(),
});

/** Every app page checks in while MCP is on, so agents can open projects and scenes in it. */
export async function POST(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  const body = pollSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Invalid app poll.' }, { status: 400 });
  return Response.json(
    { enabled: mcpEnabled(), navigation: pollAppTab(body.data.tabId, body.data.active) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
