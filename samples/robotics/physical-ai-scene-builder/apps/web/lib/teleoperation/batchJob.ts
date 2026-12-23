// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

/**
 * Batch job files for `generate_dataset.py --workers` (no Node imports). Batches run on the SDK
 * client: Generate prepares the states and settings, the client records and reports progress.
 */

export const BATCH_JOB_KIND = 'so101-batch';
export const MAX_BATCH_EPISODES_PER_STATE = 1_000;
export const MAX_BATCH_WORKERS = 64;
/** Above this many listed states the command uses the job file instead of `--state` flags. */
export const MAX_INLINE_BATCH_STATES = 10;

export interface BatchJobFileV1 {
  version: 1;
  kind: typeof BATCH_JOB_KIND;
  sceneId: number;
  sceneName: string;
  collectionId: string;
  /** Omitted: every scene state. */
  stateIds?: string[];
  episodesPerState: number;
  workers: number;
  createdAt: string;
}

export interface BatchJobInput {
  sceneId: number;
  sceneName: string;
  collectionId: string;
  /** `'all'`, or the selected states in list order. */
  stateIds: readonly string[] | 'all';
  episodesPerState: number;
  workers: number;
  now?: Date;
}

function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export function buildBatchJob(input: BatchJobInput): BatchJobFileV1 {
  return {
    version: 1,
    kind: BATCH_JOB_KIND,
    sceneId: input.sceneId,
    sceneName: input.sceneName,
    collectionId: input.collectionId,
    ...(input.stateIds === 'all' ? {} : { stateIds: [...new Set(input.stateIds)] }),
    episodesPerState: clampInteger(input.episodesPerState, 1, MAX_BATCH_EPISODES_PER_STATE),
    workers: clampInteger(input.workers, 1, MAX_BATCH_WORKERS),
    createdAt: (input.now ?? new Date()).toISOString(),
  };
}

/** Quotes one POSIX shell word so a copied command never runs injected text. */
export function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:=@-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

export function batchJobFileName(job: Pick<BatchJobFileV1, 'sceneName'>): string {
  const base = job.sceneName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'scene'}-batch-job.json`;
}

/**
 * The command to run from the `python` folder of the extracted control examples; the script finds
 * `../connection.json` itself. Few listed states (or all states) are passed inline; more need the
 * downloaded job file, saved next to `connection.json`.
 */
export function batchCommand(job: BatchJobFileV1): { command: string; needsJobFile: boolean } {
  const base = [
    'uv',
    'run',
    '--locked',
    '--extra',
    'teleoperation',
    'python',
    'so101/generate_dataset.py',
  ];
  const states = job.stateIds ?? [];
  if (states.length > MAX_INLINE_BATCH_STATES) {
    return {
      command: [...base, '--job', `../${batchJobFileName(job)}`].map(shellQuote).join(' '),
      needsJobFile: true,
    };
  }
  const words = [
    ...base,
    '--workers',
    String(job.workers),
    '--episodes-per-state',
    String(job.episodesPerState),
    ...states.flatMap((stateId) => ['--state', stateId]),
  ];
  return { command: words.map(shellQuote).join(' '), needsJobFile: false };
}
