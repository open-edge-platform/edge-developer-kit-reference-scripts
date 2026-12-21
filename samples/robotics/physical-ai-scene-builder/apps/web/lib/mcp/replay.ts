// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { dataPath } from '@mujoco-studio/payload/storage';

import { integrationPath } from '@/lib/process/integrationPaths';
import {
  removeUntrackedSessionDirectories,
  resolvePythonRunner,
} from '@/lib/process/pythonWorkerProcess';
import { runOneShotProcess } from '@/lib/process/runOneShotProcess';

import { dispatchCommand, onEditorDisconnect } from './bridge';

/** The live scene, meshes included; a splat backdrop is left out (physics does not use it). */
export const MAX_SCENE_BUNDLE_BYTES = 1024 ** 3;
const REPLAY_TIMEOUT_MS = 10 * 60_000;
const CALIBRATE_TIMEOUT_MS = 30 * 60_000;
const MAX_RUNS_PER_EDITOR = 20;

interface PendingUpload {
  editorToken: string;
  file: string;
  received: boolean;
}
export interface ReplayRun {
  id: string;
  editorToken: string;
  kind: 'replay' | 'calibrate';
  directory: string;
  createdAt: string;
  episodes: number[];
}

const globalReplays = globalThis as typeof globalThis & {
  sceneMcpBundleUploads?: Map<string, PendingUpload>;
  sceneMcpReplayRuns?: Map<string, ReplayRun>;
  sceneMcpReplayCleanup?: Promise<void>;
};
const uploads = (globalReplays.sceneMcpBundleUploads ??= new Map());
const runs = (globalReplays.sceneMcpReplayRuns ??= new Map());

const bundlesRoot = () => dataPath('mcp-replays', 'bundles');
const runsRoot = () => dataPath('mcp-replays', 'runs');

onEditorDisconnect((editorToken) => {
  for (const [id, upload] of uploads) {
    if (upload.editorToken !== editorToken) continue;
    uploads.delete(id);
    rm(upload.file, { force: true }).catch(() => undefined);
  }
  for (const [id, run] of runs) {
    if (run.editorToken !== editorToken) continue;
    runs.delete(id);
    rm(run.directory, { recursive: true, force: true }).catch(() => undefined);
  }
});

/** Runs and bundles live as long as their MCP connection; a restart leaves folders nobody owns. */
function removeStaleFiles(): Promise<void> {
  return (globalReplays.sceneMcpReplayCleanup ??= Promise.all([
    removeUntrackedSessionDirectories(
      runsRoot(),
      [...runs.values()].map((run) => run.directory),
    ),
    rm(bundlesRoot(), { recursive: true, force: true }),
  ])
    .then(() => undefined)
    .catch(() => undefined));
}

/**
 * Stores the scene bundle the editor uploads for `export_scene_bundle`. Only an upload the server
 * asked this editor for is accepted, once.
 */
export async function acceptSceneBundle(
  editorToken: string,
  uploadId: string,
  body: ReadableStream<Uint8Array> | null,
): Promise<void> {
  const upload = uploads.get(uploadId);
  if (!upload || upload.editorToken !== editorToken || upload.received) {
    throw new Error('No scene export is waiting for this upload.');
  }
  if (!body) throw new Error('Send the scene bundle as the request body.');
  upload.received = true;
  await mkdir(path.dirname(upload.file), { recursive: true, mode: 0o750 });
  let total = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.byteLength;
      callback(
        total > MAX_SCENE_BUNDLE_BYTES ? new Error('The scene bundle is larger than 1 GB.') : null,
        chunk,
      );
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>),
      limit,
      createWriteStream(upload.file, { flags: 'wx', mode: 0o640 }),
    );
  } catch (error) {
    await rm(upload.file, { force: true });
    throw error;
  }
}

/** Asks the editor for its current scene (unsaved edits included) as a .mujoco-scene file. */
async function exportSceneBundle(editorToken: string): Promise<{ file: string; uploadId: string }> {
  await removeStaleFiles();
  const uploadId = randomUUID();
  const file = path.join(bundlesRoot(), `${uploadId}.mujoco-scene`);
  uploads.set(uploadId, { editorToken, file, received: false });
  const result = await dispatchCommand(editorToken, {
    tool: 'export_scene_bundle',
    input: { uploadId },
  });
  if (result.error) {
    uploads.delete(uploadId);
    await rm(file, { force: true });
    throw new Error(result.error);
  }
  const written = await stat(file).catch(() => null);
  if (!written?.size) {
    uploads.delete(uploadId);
    throw new Error('The editor did not upload the scene. Keep the editor tab open and retry.');
  }
  return { file, uploadId };
}

function trackRun(run: ReplayRun) {
  runs.set(run.id, run);
  const mine = [...runs.values()].filter((item) => item.editorToken === run.editorToken);
  for (const old of mine.slice(0, Math.max(0, mine.length - MAX_RUNS_PER_EDITOR))) {
    runs.delete(old.id);
    rm(old.directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Runs `robotic_studio.replay` on the editor's live scene: `replay` drives the robots with
 * recorded episodes, `calibrate` tunes physics. Per-episode trajectories stay on disk for the editor.
 */
export async function runReplayWorker(
  editorToken: string,
  kind: 'replay' | 'calibrate',
  datasetRoot: string,
  episodes: number[],
  config: Record<string, unknown>,
): Promise<{ runId: string; result: Record<string, unknown> }> {
  const bundle = await exportSceneBundle(editorToken);
  const id = randomUUID();
  const directory = path.join(runsRoot(), id);
  try {
    await mkdir(directory, { recursive: true, mode: 0o750 });
    const runner = resolvePythonRunner(integrationPath(), 'teleoperation');
    const outcome = await runOneShotProcess(
      runner.command,
      [
        ...runner.args,
        '-m',
        'robotic_studio.replay',
        kind,
        bundle.file,
        datasetRoot,
        directory,
        '--config',
        JSON.stringify({ ...config, episodes }),
      ],
      {
        cwd: integrationPath(),
        timeoutMs: kind === 'replay' ? REPLAY_TIMEOUT_MS : CALIBRATE_TIMEOUT_MS,
      },
    );
    if (outcome.code !== 0) {
      const detail = outcome.stderr.trim().split(/\r?\n/).filter(Boolean).at(-1);
      throw new Error(detail || `The ${kind} worker failed.`);
    }
    const result = JSON.parse(outcome.stdout.trim().split(/\r?\n/).at(-1) ?? 'null') as Record<
      string,
      unknown
    >;
    trackRun({ id, editorToken, kind, directory, createdAt: new Date().toISOString(), episodes });
    return { runId: id, result };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  } finally {
    uploads.delete(bundle.uploadId);
    await rm(bundle.file, { force: true });
  }
}

export function listReplayRuns(editorToken: string) {
  return [...runs.values()]
    .filter((run) => run.editorToken === editorToken)
    .map(({ id, kind, createdAt, episodes }) => ({ id, kind, createdAt, episodes }));
}

/** One episode's sim and recorded joints and object poses from a run, for the editor to plot. */
export async function readRunTrajectory(
  editorToken: string,
  runId: string,
  episode: number,
): Promise<unknown> {
  const run = runs.get(runId);
  if (!run || run.editorToken !== editorToken) throw new Error('Unknown replay run.');
  if (!run.episodes.includes(episode)) throw new Error(`Episode ${episode} is not in this run.`);
  return JSON.parse(await readFile(path.join(run.directory, `episode-${episode}.json`), 'utf8'));
}
