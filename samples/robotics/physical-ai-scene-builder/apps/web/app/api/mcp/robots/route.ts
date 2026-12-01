// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { authenticateAgent, exposedTools } from '@/lib/mcp/bridge';
import { bearerToken, checkMcpOrigin } from '@/lib/mcp/http';
import { shareRobot } from '@/lib/mcp/robotImports';

export const runtime = 'nodejs';

/**
 * Lets an agent with a shell upload a USD or MJCF robot ZIP (as the raw request body) using its
 * MCP token, because MCP tool arguments cannot carry files. Allowed while import_robot is exposed.
 */
export async function POST(request: Request) {
  const denied = checkMcpOrigin(request);
  if (denied) return denied;
  const editorToken = authenticateAgent(bearerToken(request));
  if (!editorToken) {
    return Response.json(
      { error: 'Enable MCP in the scene editor and use its Bearer token.' },
      { status: 401 },
    );
  }
  if (!exposedTools(editorToken).has('import_robot')) {
    return Response.json(
      { error: 'Robot import is not exposed to agents. Ask the user to expose import_robot.' },
      { status: 403 },
    );
  }
  try {
    return Response.json(
      await shareRobot(editorToken, {
        body: request.body,
        name: request.headers.get('x-robot-name') ?? 'robot.zip',
        source: 'agent',
      }),
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not upload the robot.' },
      { status: 400 },
    );
  }
}
