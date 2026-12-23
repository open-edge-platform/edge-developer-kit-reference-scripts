// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import {
  cancelTeleoperationStateCheck,
  getTeleoperationStateCheck,
  startTeleoperationStateCheck,
  TeleoperationSessionError,
} from '@/lib/teleoperation/sessionManager';
import { parseStateDeletionRequest } from '@/lib/teleoperation/stateDeletion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ sessionId: string }> };

function errorResponse(error: unknown): Response {
  if (error instanceof TeleoperationSessionError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return Response.json(
    { error: error instanceof Error ? error.message : 'The scenes could not be checked.' },
    { status: 500 },
  );
}

/**
 * Starts Check scenes for the pick-and-place task (`{ stateIds: [...] }` or `{ all: true }`) in
 * the worker's background check process. Poll GET for progress; DELETE stops it.
 */
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { sessionId } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new TeleoperationSessionError('The check request must be valid JSON.', 400);
    }
    const requested = parseStateDeletionRequest(body);
    if (!requested) {
      throw new TeleoperationSessionError(
        'Send either a non-empty stateIds list or all: true.',
        400,
      );
    }
    return Response.json(await startTeleoperationStateCheck(sessionId, requested), {
      status: 202,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    return Response.json(await getTeleoperationStateCheck((await context.params).sessionId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext): Promise<Response> {
  try {
    return Response.json(await cancelTeleoperationStateCheck((await context.params).sessionId));
  } catch (error) {
    return errorResponse(error);
  }
}
