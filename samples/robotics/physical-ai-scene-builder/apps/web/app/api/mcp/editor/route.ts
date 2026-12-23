// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

import {
  appKeyForEditor,
  connectEditor,
  disconnect,
  pollEditor,
  suspendEditor,
} from '@/lib/mcp/bridge';
import { editorSceneSchema } from '@/lib/mcp/contracts';
import { listDatasets } from '@/lib/mcp/datasets';
import { listImageJobs, listImages } from '@/lib/mcp/imageJobs';
import { bearerToken, checkMcpOrigin } from '@/lib/mcp/http';
import { listRobotImportJobs, listSharedRobots } from '@/lib/mcp/robotImports';
import { readReplication } from '@/lib/mcp/replication';

export const runtime = 'nodejs';

const pollSchema = z.object({
  completion: z
    .object({
      id: z.string().uuid(),
      result: z.object({ data: z.unknown().optional(), error: z.string().max(10000).optional() }),
    })
    .optional(),
  scene: editorSceneSchema.nullable().optional(),
  /** The tab is visible and focused, so agent scene tools should act on it. */
  active: z.boolean().optional(),
});
const connectSchema = z.object({
  projectId: z.number().int().positive().nullable().optional(),
  resume: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

/**
 * A scene editor tab connects (no Authorization) while MCP is on, then polls with its editor token
 * for agent commands. Shared images, robots, and datasets belong to the whole app.
 */
export async function POST(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  try {
    if (!request.headers.has('authorization')) {
      const body = connectSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return Response.json({ error: 'Invalid MCP connect.' }, { status: 400 });
      return Response.json(connectEditor(body.data.projectId ?? null, body.data.resume), {
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    const body = pollSchema.safeParse(await request.json());
    if (!body.success) return Response.json({ error: 'Invalid editor poll.' }, { status: 400 });
    const editorToken = bearerToken(request);
    const command = pollEditor(
      editorToken,
      body.data.completion,
      body.data.scene,
      body.data.active,
    );
    const key = appKeyForEditor(editorToken);
    return Response.json(
      {
        command,
        images: listImages(key),
        jobs: listImageJobs(key),
        robots: listSharedRobots(key),
        robotJobs: listRobotImportJobs(key),
        datasets: listDatasets(key),
        replication: body.data.scene
          ? await readReplication(body.data.scene).catch(() => null)
          : null,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'MCP bridge failed.' },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  // A tab that is reloading or closing suspends, so it can resume with the same editor token.
  if (new URL(request.url).searchParams.get('suspend') === '1') suspendEditor(bearerToken(request));
  else disconnect(bearerToken(request));
  return new Response(null, { status: 204 });
}
