// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { appKeyForEditor } from '@/lib/mcp/bridge';
import { bearerToken, checkMcpOrigin } from '@/lib/mcp/http';
import { readRunTrajectory } from '@/lib/mcp/replay';

export const runtime = 'nodejs';

/** One replayed episode: sim and recorded joints over time and object poses, for the editor. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ runId: string; episode: string }> },
) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  const { runId, episode } = await params;
  if (!/^[0-9a-f-]{36}$/.test(runId) || !/^\d{1,6}$/.test(episode)) {
    return Response.json({ error: 'Invalid run or episode.' }, { status: 400 });
  }
  try {
    const key = appKeyForEditor(bearerToken(request));
    return Response.json(await readRunTrajectory(key, runId, Number(episode)), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not read the run.' },
      { status: 404 },
    );
  }
}
