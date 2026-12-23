// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { TELEOPERATION_MAX_TASK_CHARS } from '@mujoco-studio/types';

import {
  discardTeleoperationRecording,
  retryTeleoperationRecording,
  saveTeleoperationRecording,
  startTeleoperationRecording,
  stopTeleoperationRecording,
  TeleoperationSessionError,
} from '@/lib/teleoperation/sessionManager';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ sessionId: string }> };

function errorResponse(error: unknown, fallback: string): Response {
  if (error instanceof TeleoperationSessionError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return Response.json(
    { error: error instanceof Error ? error.message : fallback },
    { status: 500 },
  );
}

/** The required `{ task }` text: the instruction saved with the recording. */
async function taskFrom(request: Request): Promise<string> {
  const text = await request.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new TeleoperationSessionError('Send { "task": text } as JSON to start a recording.', 400);
  }
  const task = body && typeof body === 'object' ? (body as { task?: unknown }).task : undefined;
  if (typeof task !== 'string' || !task.trim()) {
    throw new TeleoperationSessionError('A task prompt is required to start a recording.', 400);
  }
  if (task.length > TELEOPERATION_MAX_TASK_CHARS) {
    throw new TeleoperationSessionError(
      `The task prompt is longer than ${TELEOPERATION_MAX_TASK_CHARS} characters.`,
      400,
    );
  }
  return task;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { sessionId } = await context.params;
    const task = await taskFrom(request);
    return Response.json(await startTeleoperationRecording(sessionId, task));
  } catch (error) {
    return errorResponse(error, 'The teleoperation recording could not be started.');
  }
}

export async function PATCH(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { sessionId } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new TeleoperationSessionError('Recording action must be valid JSON.', 400);
    }
    const action =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as { action?: unknown }).action
        : undefined;
    if (action === 'stop') return Response.json(await stopTeleoperationRecording(sessionId));
    if (action === 'save') return Response.json(await saveTeleoperationRecording(sessionId));
    if (action === 'discard') return Response.json(await discardTeleoperationRecording(sessionId));
    if (action === 'retry') return Response.json(await retryTeleoperationRecording(sessionId));
    throw new TeleoperationSessionError(
      "Recording action must be 'stop', 'save', 'discard', or 'retry'.",
      400,
    );
  } catch (error) {
    return errorResponse(error, 'The teleoperation recording could not be updated.');
  }
}
