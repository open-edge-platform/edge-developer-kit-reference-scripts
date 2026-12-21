// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

/** Why an image-to-3D job failed, as far as the app can tell. */
export type ImageTo3dFailureCode =
  | 'invalid_input'
  | 'service_starting'
  | 'service_unavailable'
  | 'out_of_memory'
  | 'deadline_exceeded'
  | 'generation_failed';

/** What the TRELLIS.2 request returned, or how it ended without a response. */
export type TrellisOutcome =
  | { kind: 'http'; status: number; detail: string; code?: string }
  | { kind: 'network'; message: string }
  | { kind: 'deadline'; serviceHealthy: boolean };

export interface ImageTo3dFailure {
  code: ImageTo3dFailureCode;
  /** HTTP status for the route's error. */
  status: number;
  message: string;
}

const INVALID_INPUT_STATUSES = new Set([400, 413, 415, 422]);

export function classifyTrellisFailure(
  outcome: TrellisOutcome,
  serviceStatus: 'stopped' | 'starting' | 'running' | 'error',
): { code: ImageTo3dFailureCode; status: number } {
  if (outcome.kind === 'deadline') {
    return outcome.serviceHealthy
      ? { code: 'deadline_exceeded', status: 504 }
      : { code: 'service_unavailable', status: 503 };
  }
  if (outcome.kind === 'network') {
    return serviceStatus === 'starting'
      ? { code: 'service_starting', status: 503 }
      : { code: 'service_unavailable', status: 502 };
  }
  // Only an explicit report counts as out of memory; a timeout or crash alone does not.
  if (outcome.code === 'out_of_memory') return { code: 'out_of_memory', status: 507 };
  if (INVALID_INPUT_STATUSES.has(outcome.status)) return { code: 'invalid_input', status: 422 };
  return { code: 'generation_failed', status: 422 };
}

function seconds(ms: number): string {
  return `${Math.max(0, Math.round(ms / 1000))} s`;
}

/** One-paragraph message: what failed, where, after how long, what to try, and the job ID. */
export function imageTo3dFailureMessage({
  code,
  detail,
  stage,
  elapsedMs,
  timeoutMs,
  jobId,
}: {
  code: ImageTo3dFailureCode;
  detail?: string;
  stage: string;
  elapsedMs: number;
  timeoutMs: number;
  jobId: string;
}): string {
  const reason = detail ? `: ${detail}` : '';
  const [summary, next] = (() => {
    switch (code) {
      case 'invalid_input':
        return [
          `TRELLIS.2 rejected the image${reason}.`,
          'Use a PNG, JPEG, or WebP image under 20 MB that shows one object.',
        ];
      case 'service_starting':
        return [
          'TRELLIS.2 is still starting and cannot take requests yet.',
          'Wait until the service shows Running, then try again.',
        ];
      case 'service_unavailable':
        return [
          'TRELLIS.2 is not running or stopped responding.',
          'Start or restart the service under Image to 3D and check its logs.',
        ];
      case 'out_of_memory':
        return [
          `The device ran out of memory while generating the model${reason}.`,
          'Choose the 512 quality, close other GPU workloads, or restart the service.',
        ];
      case 'deadline_exceeded':
        return [
          `TRELLIS.2 did not finish within ${seconds(timeoutMs)}. The service is still running, so the cause is unknown: another generation may be queued ahead, the quality may be too high for this device, or the device may be slow.`,
          'Try the 512 quality, wait for other generations to finish, or raise ROBOTIC_STUDIO_TRELLIS_TIMEOUT_MS.',
        ];
      case 'generation_failed':
        return [
          `TRELLIS.2 could not generate a 3D model${reason}.`,
          'Check the service logs for this job.',
        ];
    }
  })();
  return `${summary} Failed while ${stage} after ${seconds(elapsedMs)}. ${next} Job ID: ${jobId}.`;
}

/** FastAPI `detail`: a string, or `{ code, message }` from the TRELLIS.2 service. */
export function parseTrellisErrorBody(
  text: string,
  fallback: string,
): { detail: string; code?: string } {
  try {
    const parsed = JSON.parse(text) as { detail?: unknown };
    if (typeof parsed.detail === 'string') return { detail: parsed.detail };
    if (parsed.detail && typeof parsed.detail === 'object') {
      const { code, message } = parsed.detail as { code?: unknown; message?: unknown };
      return {
        detail: typeof message === 'string' ? message : fallback,
        ...(typeof code === 'string' ? { code } : {}),
      };
    }
  } catch {
    // Not JSON; fall through to the raw text.
  }
  return { detail: text || fallback };
}
