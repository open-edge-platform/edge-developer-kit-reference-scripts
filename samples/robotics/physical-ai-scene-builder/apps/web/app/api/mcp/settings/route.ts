// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

import {
  agentToken,
  connectedEditors,
  mcpEnabled,
  refreshAgentToken,
  setExposedTools,
  setMcpEnabled,
} from '@/lib/mcp/bridge';
import { mcpSettings } from '@/lib/mcp/appSettings';
import { exposedToolsSchema } from '@/lib/mcp/contracts';
import { checkMcpOrigin } from '@/lib/mcp/http';

export const runtime = 'nodejs';

const settingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    tools: exposedToolsSchema.optional(),
    refreshToken: z.literal(true).optional(),
  })
  .strict();

/**
 * App-wide MCP settings for the browser UI: reads them (empty body) or turns MCP on or off, sets
 * the exposed tools, or refreshes the persistent agent token. POST only, so browsers always send
 * Origin and other sites cannot read the token.
 */
export async function POST(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  const body = settingsSchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) return Response.json({ error: 'Invalid MCP settings.' }, { status: 400 });
  if (body.data.tools) setExposedTools(body.data.tools);
  if (body.data.refreshToken) refreshAgentToken();
  if (body.data.enabled !== undefined) setMcpEnabled(body.data.enabled);
  return Response.json(
    {
      enabled: mcpEnabled(),
      agentToken: agentToken(),
      exposedTools: mcpSettings().exposedTools,
      editors: connectedEditors().length,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
