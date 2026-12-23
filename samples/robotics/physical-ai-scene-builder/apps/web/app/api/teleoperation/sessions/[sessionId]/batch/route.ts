// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import {
  getTeleoperationBatch,
  TeleoperationSessionError,
} from '@/lib/teleoperation/sessionManager';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ sessionId: string }> };

function errorResponse(error: unknown): Response {
  if (error instanceof TeleoperationSessionError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return Response.json(
    { error: error instanceof Error ? error.message : 'Batch request failed.' },
    { status: 500 },
  );
}

/**
 * The batch status an SDK client last reported (`generate_dataset.py --workers`). Batches run on
 * the client, so this route is read-only.
 */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    return Response.json(await getTeleoperationBatch((await context.params).sessionId));
  } catch (error) {
    return errorResponse(error);
  }
}
