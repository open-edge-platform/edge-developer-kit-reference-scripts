// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

import { editorScene, isEditorConnected } from '@/lib/mcp/bridge';
import { REPLICATION_GATES } from '@/lib/mcp/contracts';
import { bearerToken, checkMcpOrigin } from '@/lib/mcp/http';
import { decideGate, readReplication } from '@/lib/mcp/replication';

export const runtime = 'nodejs';

const decisionSchema = z.object({
  gate: z.enum(REPLICATION_GATES),
  action: z.enum(['confirm', 'reopen']),
  feedback: z.string().max(2000).optional(),
});

function sceneOf(request: Request) {
  const token = bearerToken(request);
  if (!isEditorConnected(token)) throw new Error('MCP connection expired. Enable MCP again.');
  const scene = editorScene(token);
  if (!scene) throw new Error('Save the scene once so its replication plan has a home.');
  return scene;
}

/** The replication plan of the scene this editor has open. */
export async function GET(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  try {
    return Response.json(
      { plan: await readReplication(sceneOf(request)) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not read the plan.' },
      { status: 400 },
    );
  }
}

/** Only the editor user confirms a phase or sends it back to the agent; agents cannot reach this. */
export async function POST(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  const body = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Invalid decision.' }, { status: 400 });
  try {
    const { gate, action, feedback } = body.data;
    return Response.json({ plan: await decideGate(sceneOf(request), gate, action, feedback) });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not update the plan.' },
      { status: 400 },
    );
  }
}
