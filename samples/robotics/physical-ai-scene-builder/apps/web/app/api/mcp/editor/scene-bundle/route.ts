// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { appKeyForEditor } from '@/lib/mcp/bridge';
import { acceptSceneBundle } from '@/lib/mcp/replay';
import { bearerToken, checkMcpOrigin } from '@/lib/mcp/http';

export const runtime = 'nodejs';

/** The editor uploads its live scene (a .mujoco-scene zip) that the server asked for to replay. */
export async function POST(request: Request) {
  const denied = checkMcpOrigin(request, true);
  if (denied) return denied;
  const uploadId = new URL(request.url).searchParams.get('uploadId') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(uploadId)) {
    return Response.json({ error: 'Invalid upload id.' }, { status: 400 });
  }
  try {
    await acceptSceneBundle(appKeyForEditor(bearerToken(request)), uploadId, request.body);
    return new Response(null, { status: 204 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Could not receive the scene.' },
      { status: 400 },
    );
  }
}
