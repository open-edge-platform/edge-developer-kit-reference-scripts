// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

import { appKeyForEditor } from '@/lib/mcp/bridge';
import { bearerToken, checkMcpOrigin } from '@/lib/mcp/http';
import { removeSharedRobot, shareRobot } from '@/lib/mcp/robotImports';

export const runtime = 'nodejs';

/** The editor user shares a USD or MJCF robot ZIP (as the raw request body) with the agent. */
export async function POST(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  try {
    return Response.json(
      await shareRobot(appKeyForEditor(bearerToken(request)), {
        body: request.body,
        name: decodeURIComponent(request.headers.get('x-robot-name') ?? 'robot.zip'),
        source: 'editor',
      }),
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not share the robot.' },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  const body = z
    .object({ id: z.string().uuid() })
    .safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Invalid robot id.' }, { status: 400 });
  try {
    await removeSharedRobot(appKeyForEditor(bearerToken(request)), body.data.id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not remove the robot.' },
      { status: 400 },
    );
  }
}
