// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { Button, cn } from '@mujoco-studio/ui';
import { useQueryClient } from '@tanstack/react-query';
import { FolderUp, ImagePlus, X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ReplicationSection } from './ReplicationSection';

import { McpAppControl, type McpStatus } from '@/components/mcp/McpAppControl';
import { tabIsActive, useMcpApp } from '@/components/mcp/McpAppProvider';
import {
  commandSchema,
  MAX_SHARED_DATASETS,
  type CommandResult,
  type EditorCommand,
  type EditorScene,
  type PendingCommand,
  type ReplicationGate,
} from '@/lib/mcp/contracts';
import type { ImageJobSummary, SharedImageSummary } from '@/lib/mcp/imageJobs';
import type { RobotImportJobSummary, SharedRobotSummary } from '@/lib/mcp/robotImports';
import type { SharedDatasetSummary } from '@/lib/mcp/datasets';
import type { ReplicationPlan } from '@/lib/mcp/replication';
import { URL_CHARS } from '@/lib/http/urlChars';

/** Per tab (sessionStorage), so a reload resumes the editor connection but a copied tab does not. */
const RESUME_KEY_PREFIX = 'mcp-editor-session:';
/** After a failed connection, wait before trying again so a broken server is not hammered. */
const RECONNECT_DELAY = 3_000;

function readResumeToken(key: string): string | undefined {
  try {
    const value = window.sessionStorage.getItem(RESUME_KEY_PREFIX + key);
    return value && /^[0-9a-f]{64}$/.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function writeResumeToken(key: string, editorToken: string | null) {
  try {
    if (editorToken) window.sessionStorage[RESUME_KEY_PREFIX + key] = editorToken;
    else window.sessionStorage.removeItem(RESUME_KEY_PREFIX + key);
  } catch {
    // Without storage a reload simply connects the editor again.
  }
}

interface Connection {
  editorToken: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The scene editor's MCP connection. MCP is switched on and off for the whole app; while it is on,
 * this editor connects by itself so agent scene tools run here.
 */
export function McpPanel({
  onCommand,
  projectId,
  unavailableReason,
  resumeKey,
  scene,
  unsavedChanges = false,
}: {
  onCommand: (command: EditorCommand, assertConnected: () => void) => Promise<unknown>;
  /** Where agent-imported robots are saved. */
  projectId?: number;
  unavailableReason?: string;
  /** Identifies the scene, so a reloaded tab resumes MCP for the same scene only. */
  resumeKey?: string;
  /** The saved scene, so the server keeps its replication plan; null before the first save. */
  scene?: EditorScene | null;
  /** Agents that open another scene ask first while this editor has unsaved changes. */
  unsavedChanges?: boolean;
}) {
  const app = useMcpApp();
  const wantConnected = Boolean(app.settings?.enabled) && !unavailableReason;
  const exposedTools = app.settings?.exposedTools ?? [];
  const [connection, setConnection] = useState<Connection | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [retryBlocked, setRetryBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState<string | null>(null);
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandError, setCommandError] = useState(false);
  const [images, setImages] = useState<SharedImageSummary[]>([]);
  const [jobs, setJobs] = useState<ImageJobSummary[]>([]);
  const [datasets, setDatasets] = useState<SharedDatasetSummary[]>([]);
  const [datasetImporting, setDatasetImporting] = useState<string | null>(null);
  const [robots, setRobots] = useState<SharedRobotSummary[]>([]);
  const [robotJobs, setRobotJobs] = useState<RobotImportJobSummary[]>([]);
  const [robotSharing, setRobotSharing] = useState<string | null>(null);
  const [replication, setReplication] = useState<ReplicationPlan | null>(null);
  const sceneRef = useRef(scene ?? null);
  useEffect(() => {
    sceneRef.current = scene ?? null;
  }, [scene]);
  const { setUnsavedChanges } = app;
  useEffect(() => {
    setUnsavedChanges(unsavedChanges);
    return () => setUnsavedChanges(false);
  }, [setUnsavedChanges, unsavedChanges]);
  const queryClient = useQueryClient();
  const imageInputRef = useRef<HTMLInputElement>(null);
  const datasetInputRef = useRef<HTMLInputElement>(null);
  const robotInputRef = useRef<HTMLInputElement>(null);
  const finishedJobsRef = useRef(new Set<string>());
  const finishedRobotJobsRef = useRef(new Set<string>());
  const connectionRef = useRef<Connection | null>(null);
  const connectingRef = useRef(false);
  const revokeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function shareImage(file: File) {
    const current = connectionRef.current;
    if (!current) return;
    const body = new FormData();
    body.append('image', file);
    try {
      const response = await fetch('/api/mcp/editor/images', {
        method: 'POST',
        headers: { Authorization: `Bearer ${current.editorToken}` },
        body,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not share the image.');
      setImages((shared) => [...shared, result]);
      setError(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not share the image.');
    }
  }

  async function removeImage(id: string) {
    const current = connectionRef.current;
    if (!current) return;
    const url = new URL('/api/mcp/editor/images', window.location.origin);
    url.searchParams.set('id', id);
    let target = '';
    for (const character of `${url.pathname}${url.search}`) {
      let allowedCharacter = '';
      for (const allowed of URL_CHARS) {
        if (allowed === character) {
          allowedCharacter = allowed;
          break;
        }
      }
      if (!allowedCharacter) {
        setError('Could not remove the image.');
        return;
      }
      target += allowedCharacter;
    }
    const response = await fetch(target, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${current.editorToken}` },
    });
    if (response.ok) setImages((shared) => shared.filter((image) => image.id !== id));
    else setError('Could not remove the image.');
  }

  async function shareDataset(file: File) {
    const current = connectionRef.current;
    if (!current) return;
    setDatasetImporting(file.name);
    try {
      const response = await fetch('/api/mcp/editor/datasets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${current.editorToken}`,
          'Content-Type': file.type || 'application/octet-stream',
          'X-Dataset-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not share the dataset.');
      setDatasets((shared) => [...shared.filter((dataset) => dataset.id !== result.id), result]);
      setError(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not share the dataset.');
    } finally {
      setDatasetImporting(null);
    }
  }

  async function removeDataset(id: string) {
    const current = connectionRef.current;
    if (!current) return;
    const response = await fetch('/api/mcp/editor/datasets', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${current.editorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id }),
    });
    if (response.ok) setDatasets((shared) => shared.filter((dataset) => dataset.id !== id));
    else setError('Could not remove the dataset.');
  }

  async function shareRobot(file: File) {
    const current = connectionRef.current;
    if (!current) return;
    setRobotSharing(file.name);
    try {
      const response = await fetch('/api/mcp/editor/robots', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${current.editorToken}`,
          'Content-Type': 'application/zip',
          'X-Robot-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not share the robot.');
      setRobots((shared) => [...shared.filter((robot) => robot.id !== result.id), result]);
      setError(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not share the robot.');
    } finally {
      setRobotSharing(null);
    }
  }

  async function removeRobot(id: string) {
    const current = connectionRef.current;
    if (!current) return;
    const response = await fetch('/api/mcp/editor/robots', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${current.editorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id }),
    });
    if (response.ok) setRobots((shared) => shared.filter((robot) => robot.id !== id));
    else setError('Could not remove the robot.');
  }

  async function decideGate(
    gate: ReplicationGate,
    action: 'confirm' | 'reopen',
    feedback?: string,
  ) {
    const current = connectionRef.current;
    if (!current) return;
    try {
      const response = await fetch('/api/mcp/editor/replication', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${current.editorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ gate, action, feedback }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not update the plan.');
      setReplication(result.plan);
      setError(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not update the plan.');
    }
  }

  /** Sends the scene bundle the server asked for (export_scene_bundle) with this editor's token. */
  async function uploadSceneBundle(uploadId: string, bundle: Blob) {
    const current = connectionRef.current;
    if (!current) throw new Error('MCP editor connection was stopped.');
    const url = new URL('/api/mcp/editor/scene-bundle', window.location.origin);
    url.searchParams.set('uploadId', uploadId);
    let target = '';
    for (const character of `${url.pathname}${url.search}`) {
      let allowedCharacter = '';
      for (const allowed of URL_CHARS) {
        if (allowed === character) {
          allowedCharacter = allowed;
          break;
        }
      }
      if (!allowedCharacter) throw new Error('Invalid scene upload id.');
      target += allowedCharacter;
    }
    const response = await fetch(target, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${current.editorToken}`,
        'Content-Type': 'application/zip',
      },
      body: bundle,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error ?? 'Could not send the scene to the server.');
    }
    return { bytes: bundle.size };
  }

  function clearShared() {
    setImages([]);
    setJobs([]);
    setDatasets([]);
    setRobots([]);
    setRobotJobs([]);
    setReplication(null);
  }

  /** A failed connection is dropped and retried after a delay while MCP stays on. */
  function dropConnection(message: string | null) {
    connectionRef.current = null;
    setConnection(null);
    setError(message);
    if (!message) return;
    setRetryBlocked(true);
    setTimeout(() => setRetryBlocked(false), RECONNECT_DELAY);
  }

  const connect = useEffectEvent(async () => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setConnecting(true);
    try {
      const resume = resumeKey ? readResumeToken(resumeKey) : undefined;
      const response = await fetch('/api/mcp/editor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: projectId ?? null, resume }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not connect the editor to MCP.');
      const next: Connection = { editorToken: body.editorToken };
      connectionRef.current = next;
      setConnection(next);
      if (resumeKey) writeResumeToken(resumeKey, next.editorToken);
      setError(null);
      setCommandError(false);
      setActivity(body.resumed ? 'Reconnected the editor.' : null);
    } catch (error) {
      dropConnection(error instanceof Error ? error.message : 'Could not connect the editor.');
    } finally {
      connectingRef.current = false;
      setConnecting(false);
    }
  });

  const disconnect = useEffectEvent(() => {
    const current = connectionRef.current;
    connectionRef.current = null;
    if (resumeKey) writeResumeToken(resumeKey, null);
    setConnection(null);
    setError(null);
    setCommandError(false);
    setActivity(null);
    clearShared();
    if (!current) return;
    fetch('/api/mcp/editor', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${current.editorToken}` },
    }).catch((error: unknown) => {
      console.error('Could not disconnect the MCP editor.', error);
    });
  });

  useEffect(() => {
    if (wantConnected && !connection && !retryBlocked) connect().catch(() => undefined);
    else if (!wantConnected && (connection || connectionRef.current)) disconnect();
  }, [wantConnected, connection, retryBlocked]);

  const execute = useEffectEvent(
    async (pending: PendingCommand, assertConnected: () => void): Promise<CommandResult> => {
      try {
        assertConnected();
        const command = commandSchema.parse(pending.command);
        setCommandBusy(true);
        setCommandError(false);
        setActivity(`Running ${command.tool}...`);
        const data = await onCommand(command, assertConnected);
        const result =
          command.tool === 'export_scene_bundle' && data instanceof Blob
            ? await uploadSceneBundle(command.input.uploadId, data)
            : data;
        setActivity(`Completed ${command.tool}.`);
        return { data: result };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Editor command failed.';
        setCommandError(true);
        setActivity(`Command rejected: ${message}`);
        return { error: message };
      } finally {
        setCommandBusy(false);
      }
    },
  );

  useEffect(() => {
    if (!connection) return;
    if (revokeTimerRef.current) clearTimeout(revokeTimerRef.current);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const headers = {
      Authorization: `Bearer ${connection.editorToken}`,
      'Content-Type': 'application/json',
    };
    async function poll(completion?: { id: string; result: CommandResult }) {
      try {
        const pollStartedAt = performance.now();
        const response = await fetch('/api/mcp/editor', {
          method: 'POST',
          headers,
          body: JSON.stringify({ completion, scene: sceneRef.current, active: tabIsActive() }),
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'MCP editor connection failed.');
        if (stopped) return;
        setImages(body.images ?? []);
        setDatasets(body.datasets ?? []);
        setReplication(body.replication ?? null);
        const polledJobs: ImageJobSummary[] = body.jobs ?? [];
        setJobs(polledJobs);
        // Show agent-generated objects in the Asset Browser without a manual refresh.
        const saved = polledJobs.filter(
          (job) => job.status === 'succeeded' && !finishedJobsRef.current.has(job.id),
        );
        for (const job of saved) finishedJobsRef.current.add(job.id);
        if (saved.length) queryClient.invalidateQueries({ queryKey: ['assets'] });
        setRobots(body.robots ?? []);
        const polledRobotJobs: RobotImportJobSummary[] = body.robotJobs ?? [];
        setRobotJobs(polledRobotJobs);
        // Show agent-imported robots in the Robot Browser without a manual refresh.
        const importedRobots = polledRobotJobs.filter(
          (job) => job.status === 'succeeded' && !finishedRobotJobsRef.current.has(job.id),
        );
        for (const job of importedRobots) finishedRobotJobsRef.current.add(job.id);
        if (importedRobots.length) {
          queryClient.invalidateQueries({ queryKey: ['robots'] });
          queryClient.invalidateQueries({ queryKey: ['robot-mesh-ids'] });
        }
        const pending: PendingCommand | null = body.command;
        if (pending) {
          const deadline = pollStartedAt + pending.remainingMs;
          const result = await execute(pending, () => {
            if (stopped) throw new Error('MCP editor connection was stopped.');
            if (connectionRef.current !== connection)
              throw new Error('MCP editor connection changed.');
            if (performance.now() >= deadline) throw new Error('MCP command expired.');
          });
          if (!stopped) await poll({ id: pending.id, result });
        } else {
          timer = setTimeout(() => void poll(), 1000);
        }
      } catch (error) {
        if (stopped) return;
        dropConnection(error instanceof Error ? error.message : 'MCP editor connection failed.');
      }
    }
    poll();
    // A reload or closed tab suspends the session, so the editor resumes after a reload.
    const suspend = () =>
      fetch('/api/mcp/editor?suspend=1', { method: 'DELETE', headers, keepalive: true }).catch(
        (error: unknown) => {
          console.error('Could not suspend the MCP editor connection.', error);
        },
      );
    window.addEventListener('pagehide', suspend);
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('pagehide', suspend);
      if (connectionRef.current === connection) {
        revokeTimerRef.current = setTimeout(() => {
          revokeTimerRef.current = null;
          suspend().catch(() => undefined);
        }, 0);
      }
    };
  }, [connection, queryClient]);

  const status: McpStatus | undefined = unavailableReason
    ? { label: 'Not connected', color: 'bg-white' }
    : connecting || (!connection && !error)
      ? { label: 'Connecting', color: 'bg-yellow-400', pulse: true }
      : commandBusy
        ? { label: 'Busy', color: 'bg-yellow-400', pulse: true }
        : // A rejected agent command is shown in the activity line, not as a connection error.
          error
          ? { label: 'Error', color: 'bg-red-400' }
          : undefined;

  return (
    <McpAppControl className="border-l border-border pl-3" status={status} note={unavailableReason}>
      {connection && (
        <>
          <section aria-label="Images for agent" className="space-y-2">
            <div className="flex items-center justify-between text-muted">
              <span>Images for image-to-3D</span>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 text-[11px]"
                disabled={images.length >= 8}
                onClick={() => imageInputRef.current?.click()}
              >
                <ImagePlus />
                Share image
              </Button>
            </div>
            <input
              ref={imageInputRef}
              type="file"
              aria-label="Image to share with the agent"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) shareImage(file);
              }}
            />
            {images.length > 0 && (
              <ul className="divide-y divide-border rounded border border-border">
                {images.map((image) => (
                  <li
                    key={image.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5"
                  >
                    <span className="min-w-0 truncate">
                      {image.name}
                      <span className="text-muted">
                        {' '}
                        · {formatBytes(image.sizeBytes)}
                        {image.source === 'agent' && ' · from agent'}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1"
                      aria-label={`Remove ${image.name}`}
                      onClick={() => void removeImage(image.id)}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {jobs.slice(-3).map((job) => (
              <p
                key={job.id}
                role="status"
                aria-label={`Image-to-3D job for ${job.imageName}`}
                className={cn(
                  'break-words text-[11px]',
                  job.status === 'failed' ? 'text-danger' : 'text-muted',
                )}
              >
                {job.imageName}:{' '}
                {job.status === 'running'
                  ? job.stage
                  : job.status === 'succeeded'
                    ? 'Saved to Assets.'
                    : job.error}
              </p>
            ))}
          </section>
          <section aria-label="Robot recording for agent" className="space-y-2">
            <div className="flex items-center justify-between text-muted">
              <span title="Real robot recordings: a zip of a LeRobot v3 dataset folder. The agent rebuilds its workspace: cameras, layout, and start pose.">
                Robot recordings (LeRobot v3 zip)
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 text-[11px]"
                disabled={datasets.length >= MAX_SHARED_DATASETS || Boolean(datasetImporting)}
                onClick={() => datasetInputRef.current?.click()}
              >
                <FolderUp />
                Share recording
              </Button>
            </div>
            <input
              ref={datasetInputRef}
              type="file"
              aria-label="Recording to share with the agent"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) shareDataset(file);
              }}
            />
            {datasetImporting && (
              <p role="status" className="text-[11px] text-muted">
                Importing {datasetImporting}…
              </p>
            )}
            {datasets.length > 0 && (
              <ul className="divide-y divide-border rounded border border-border">
                {datasets.map((dataset) => (
                  <li
                    key={dataset.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5"
                  >
                    <span className="min-w-0 truncate">
                      {dataset.name}
                      <span className="text-muted">
                        {' '}
                        · {dataset.totalEpisodes} episode
                        {dataset.totalEpisodes === 1 ? '' : 's'} · {dataset.cameras.length} camera
                        {dataset.cameras.length === 1 ? '' : 's'}
                        {dataset.robotType && ` · ${dataset.robotType}`}
                        {dataset.source === 'agent' && ' · from agent'}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1"
                      aria-label={`Remove ${dataset.name}`}
                      onClick={() => void removeDataset(dataset.id)}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {exposedTools.includes('import_robot') && (
            <section aria-label="Robots for agent" className="space-y-2">
              <div className="flex items-center justify-between text-muted">
                <span title="A USD or MJCF robot as a ZIP. The agent converts it into a robot of this project and adds it to the scene.">
                  Robot import (USD or MJCF zip)
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 text-[11px]"
                  disabled={!projectId || robots.length >= 2 || Boolean(robotSharing)}
                  title={
                    !projectId
                      ? 'Open a scene from a project to import robots.'
                      : robots.length >= 2
                        ? 'Two robot ZIPs are shared; remove one to share another.'
                        : undefined
                  }
                  onClick={() => robotInputRef.current?.click()}
                >
                  <FolderUp />
                  Share robot ZIP
                </Button>
              </div>
              <input
                ref={robotInputRef}
                type="file"
                aria-label="Robot ZIP to share with the agent"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) shareRobot(file);
                }}
              />
              {robotSharing && (
                <p role="status" className="text-[11px] text-muted">
                  Sharing {robotSharing}…
                </p>
              )}
              {robots.length > 0 && (
                <ul className="divide-y divide-border rounded border border-border">
                  {robots.map((robot) => (
                    <li
                      key={robot.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5"
                    >
                      <span className="min-w-0 truncate">
                        {robot.name}
                        <span className="text-muted">
                          {' '}
                          · {formatBytes(robot.sizeBytes)}
                          {robot.source === 'agent' && ' · from agent'}
                        </span>
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-1"
                        aria-label={`Remove ${robot.name}`}
                        onClick={() => void removeRobot(robot.id)}
                      >
                        <X />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {robots.length >= 2 && (
                <p className="text-[11px] text-muted">
                  At most two robot ZIPs at a time; remove one to share another.
                </p>
              )}
              {robotJobs.slice(-3).map((job) => (
                <p
                  key={job.id}
                  role="status"
                  aria-label={`Robot import job for ${job.fileName}`}
                  className={cn(
                    'break-words text-[11px]',
                    job.status === 'failed' ? 'text-danger' : 'text-muted',
                  )}
                >
                  {job.fileName}:{' '}
                  {job.status === 'running'
                    ? job.stage
                    : job.status === 'succeeded'
                      ? `Saved to Robots as ${job.robot?.name}.`
                      : job.error}
                </p>
              ))}
            </section>
          )}
          <ReplicationSection plan={replication} onDecide={decideGate} />
        </>
      )}
      {activity && (
        <p
          role="status"
          className={cn('break-words text-[11px]', commandError ? 'text-danger' : 'text-muted')}
        >
          {activity}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </McpAppControl>
  );
}
