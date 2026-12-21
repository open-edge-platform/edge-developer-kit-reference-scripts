// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { agentSession, authenticateAgent } from '@/lib/mcp/bridge';
import { bearerToken, checkMcpOrigin } from '@/lib/mcp/http';
import { handleMcpRequest } from '@/lib/mcp/server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const denied = checkMcpOrigin(request);
  if (denied) return denied;
  const token = bearerToken(request);
  const session = authenticateAgent(token);
  if (!session) {
    if (agentSession(token) === 'disabled') {
      return Response.json(
        {
          error:
            'MCP is off in Scene Builder. Ask the user to turn MCP on; the token stays the same.',
        },
        { status: 503, headers: { 'Retry-After': '5' } },
      );
    }
    return Response.json(
      {
        error:
          'This MCP token is not valid. The token stays the same until the user refreshes it; copy the current Bearer token from the MCP dialog in Scene Builder (restart your MCP client if it reads its settings only at startup).',
      },
      { status: 401 },
    );
  }
  return handleMcpRequest(request, session);
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}
