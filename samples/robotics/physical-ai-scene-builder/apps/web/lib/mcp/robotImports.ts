// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { dataPath } from '@mujoco-studio/payload/storage';

import { removeUntrackedSessionDirectories } from '@/lib/process/pythonWorkerProcess';
import { ROBOT_IMPORT_LIMIT_LABELS, ROBOT_IMPORT_LIMITS } from '@/lib/process/robotImportFiles';
import { selectionFromZip, type RobotImportResult } from '@/lib/scenes/robotImportApi';

import { editorProjectId, isEditorConnected, onEditorDisconnect } from './bridge';

const MAX_SHARED_ROBOTS = 2;
const MAX_JOBS = 20;
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
/** Files that can be a robot's entry point; meshes and textures are not. */
const ROBOT_FILE = /\.(xml|mjcf|usd|usda|usdc|usdz)$/i;

export type SharedRobotSource = 'editor' | 'agent';
interface SharedRobot {
  id: string;
  name: string;
  sizeBytes: number;
  source: SharedRobotSource;
  sharedAt: string;
  directory: string;
  archive: string;
}
type JobStatus = 'running' | 'succeeded' | 'failed';
interface RobotImportJob {
  id: string;
  fingerprint: string;
  requestId: string;
  fileId: string;
  fileName: string;
  status: JobStatus;
  stage: string;
  robot: RobotImportResult['robot'] | null;
  summary: RobotImportResult['summary'] | null;
  warnings: string[];
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  controller: AbortController;
}
interface RobotSession {
  robots: Map<string, SharedRobot>;
  jobs: Map<string, RobotImportJob>;
  uploading: number;
  /** Imports run one at a time; each new job waits for this. */
  queue: Promise<void>;
}

const globalRobots = globalThis as typeof globalThis & {
  sceneMcpRobotSessions?: Map<string, RobotSession>;
  sceneMcpRobotCleanup?: Promise<void>;
};
const robotSessions = (globalRobots.sceneMcpRobotSessions ??= new Map<string, RobotSession>());

const sharesRoot = () => dataPath('mcp-robots');

onEditorDisconnect((editorToken) => {
  const session = robotSessions.get(editorToken);
  robotSessions.delete(editorToken);
  for (const job of session?.jobs.values() ?? []) job.controller.abort();
  for (const robot of session?.robots.values() ?? []) {
    rm(robot.directory, { recursive: true, force: true }).catch(() => undefined);
  }
});

/** Shared ZIPs live only as long as their MCP connection; a restart leaves folders nobody owns. */
function removeStaleShares(): Promise<void> {
  return (globalRobots.sceneMcpRobotCleanup ??= removeUntrackedSessionDirectories(
    sharesRoot(),
    [...robotSessions.values()].flatMap((session) =>
      [...session.robots.values()].map((robot) => robot.directory),
    ),
  ).catch(() => undefined));
}

function sessionFor(editorToken: string): RobotSession {
  if (!isEditorConnected(editorToken)) {
    throw new Error('MCP connection expired. Turn MCP on again.');
  }
  let session = robotSessions.get(editorToken);
  if (!session) {
    session = { robots: new Map(), jobs: new Map(), uploading: 0, queue: Promise.resolve() };
    robotSessions.set(editorToken, session);
  }
  return session;
}

export type SharedRobotSummary = ReturnType<typeof robotSummary>;
function robotSummary({ directory: _directory, archive: _archive, ...robot }: SharedRobot) {
  return { ...robot, fileId: robot.id };
}

export type RobotImportJobSummary = ReturnType<typeof jobSummary>;
function jobSummary({
  controller: _controller,
  fingerprint: _fingerprint,
  requestId: _requestId,
  ...job
}: RobotImportJob) {
  return { ...job, jobId: job.id };
}

async function writeUpload(body: ReadableStream<Uint8Array>, file: string): Promise<number> {
  const handle = await open(file, 'wx', 0o640);
  const reader = body.getReader();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return total;
      total += value.byteLength;
      if (total > ROBOT_IMPORT_LIMITS.totalBytes) {
        await reader.cancel();
        throw new Error(`Share a robot ZIP smaller than ${ROBOT_IMPORT_LIMIT_LABELS.totalBytes}.`);
      }
      await handle.write(value);
    }
  } finally {
    await handle.close();
  }
}

async function isZipFile(file: string): Promise<boolean> {
  const handle = await open(file, 'r');
  try {
    const head = Buffer.alloc(ZIP_MAGIC.length);
    await handle.read(head, 0, head.length, 0);
    return ZIP_MAGIC.every((byte, index) => head[index] === byte);
  } finally {
    await handle.close();
  }
}

/** Saves an uploaded robot ZIP (USD or MJCF) for this MCP connection; it is deleted with it. */
export async function shareRobot(
  editorToken: string,
  upload: { body: ReadableStream<Uint8Array> | null; name: string; source: SharedRobotSource },
): Promise<SharedRobotSummary> {
  if (!upload.body) throw new Error('Send the robot ZIP as the request body.');
  await removeStaleShares();
  const session = sessionFor(editorToken);
  if (session.robots.size + session.uploading >= MAX_SHARED_ROBOTS) {
    throw new Error(
      `Remove a shared robot first; at most ${MAX_SHARED_ROBOTS} can be shared at a time.`,
    );
  }
  session.uploading += 1;
  const id = randomUUID();
  const directory = dataPath('mcp-robots', id);
  try {
    await mkdir(directory, { recursive: true, mode: 0o750 });
    const archive = path.join(directory, 'robot.zip');
    const sizeBytes = await writeUpload(upload.body, archive);
    if (!sizeBytes || !(await isZipFile(archive))) {
      throw new Error('Share a robot ZIP file (USD or MJCF robot).');
    }
    if (robotSessions.get(editorToken) !== session) {
      throw new Error('MCP connection expired. Turn MCP on again.');
    }
    const robot: SharedRobot = {
      id,
      name: upload.name.trim().slice(0, 200) || 'robot.zip',
      sizeBytes,
      source: upload.source,
      sharedAt: new Date().toISOString(),
      directory,
      archive,
    };
    session.robots.set(id, robot);
    return robotSummary(robot);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  } finally {
    session.uploading -= 1;
  }
}

export async function removeSharedRobot(editorToken: string, fileId: string) {
  const session = sessionFor(editorToken);
  const robot = session.robots.get(fileId);
  if (!robot) return;
  for (const job of session.jobs.values()) {
    if (job.fileId === fileId && job.status === 'running') job.controller.abort();
  }
  session.robots.delete(fileId);
  await rm(robot.directory, { recursive: true, force: true });
}

export function listSharedRobots(editorToken: string): SharedRobotSummary[] {
  return [...(robotSessions.get(editorToken)?.robots.values() ?? [])].map(robotSummary);
}

export function listRobotImportJobs(editorToken: string): RobotImportJobSummary[] {
  return [...(robotSessions.get(editorToken)?.jobs.values() ?? [])].map(jobSummary);
}

export function getRobotImportJob(editorToken: string, jobId: string): RobotImportJobSummary {
  const job = robotSessions.get(editorToken)?.jobs.get(jobId);
  if (!job) throw new Error('Unknown robot import job. Start one with import_robot.');
  return jobSummary(job);
}

/** Reads the shared ZIP and saves it as a project robot; failures land on the job, not the caller. */
async function runImport(
  job: RobotImportJob,
  robot: SharedRobot,
  projectId: number,
  input: { name?: string; entry?: string },
) {
  const { importRobot } = await import('@/lib/process/robotImport');
  job.stage = 'Reading the ZIP';
  const archive = new File([new Uint8Array(await readFile(robot.archive))], robot.name);
  const selection = await selectionFromZip(archive);
  if (selection.models) {
    throw new Error('This ZIP holds several robots. Share a ZIP with one robot.');
  }
  if (!selection.files.length) throw new Error('The ZIP has no robot files.');
  const candidates = selection.files
    .map(({ path: entryPath }) => entryPath)
    .filter((entryPath) => ROBOT_FILE.test(entryPath));
  const entry = input.entry;
  if (
    entry &&
    !selection.files.some(
      ({ path: entryPath }) => entryPath === entry || entryPath.endsWith(`/${entry}`),
    )
  ) {
    throw new Error(
      `entry '${input.entry}' is not in the ZIP; robot files in it: ${candidates.join(', ') || 'none'}.`,
    );
  }
  job.stage = 'Converting and saving the robot';
  const result = await importRobot({
    projectId,
    entries: selection.files.map(({ path: entryPath, file }) => ({ path: entryPath, file })),
    name: input.name,
    entry: input.entry,
    signal: job.controller.signal,
  });
  if (!input.entry && candidates.length > 1) {
    result.warnings = [
      ...result.warnings,
      `The ZIP holds several robot files (${candidates.join(', ')}); pass entry to import a different one.`,
    ];
  }
  return result;
}

/**
 * Starts the conversion in the background and returns at once; agents poll get_robot_import_job.
 * Conversion can take minutes, which is longer than an MCP request.
 */
export function startRobotImport(
  editorToken: string,
  input: { requestId: string; fileId: string; name?: string; entry?: string },
): RobotImportJobSummary {
  const session = sessionFor(editorToken);
  const fingerprint = JSON.stringify([input.fileId, input.name ?? null, input.entry ?? null]);
  const existing = [...session.jobs.values()].find((job) => job.requestId === input.requestId);
  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      throw new Error('requestId was already used for a different command.');
    }
    return jobSummary(existing);
  }
  const robot = session.robots.get(input.fileId);
  if (!robot) throw new Error('Unknown fileId. Call list_shared_robots for the shared robot ZIPs.');
  const projectId = editorProjectId(editorToken);
  if (projectId === null) {
    throw new Error(
      'The editor has no project open. Open the scene from a project and reconnect MCP.',
    );
  }
  if (session.jobs.size >= MAX_JOBS) {
    const finished = [...session.jobs.values()].find((job) => job.status !== 'running');
    if (finished) session.jobs.delete(finished.id);
  }
  const waiting = [...session.jobs.values()].some((job) => job.status === 'running');
  const job: RobotImportJob = {
    id: randomUUID(),
    fingerprint,
    requestId: input.requestId,
    fileId: robot.id,
    fileName: robot.name,
    status: 'running',
    stage: waiting ? 'Waiting for the previous import' : 'Starting',
    robot: null,
    summary: null,
    warnings: [],
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    controller: new AbortController(),
  };
  session.jobs.set(job.id, job);
  const run = session.queue.then(() => {
    if (job.controller.signal.aborted) throw new Error('cancelled');
    return runImport(job, robot, projectId, input);
  });
  session.queue = run.then(
    () => undefined,
    () => undefined,
  );
  run.then(
    (result) => {
      job.robot = result.robot;
      job.summary = result.summary;
      job.warnings = result.warnings;
      job.status = 'succeeded';
      job.stage = 'Done';
      job.finishedAt = new Date().toISOString();
    },
    (error: unknown) => {
      job.status = 'failed';
      job.error = job.controller.signal.aborted
        ? 'The import was cancelled because the editor disconnected or the ZIP was removed.'
        : error instanceof Error
          ? error.message
          : 'The robot could not be imported.';
      job.finishedAt = new Date().toISOString();
    },
  );
  return jobSummary(job);
}
