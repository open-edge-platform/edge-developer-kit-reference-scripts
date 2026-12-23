// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

import { mcpSettings, refreshMcpAgentToken, updateMcpSettings } from './appSettings';
import {
  REQUIRED_MCP_TOOLS,
  type CommandResult,
  type EditorCommand,
  type EditorScene,
  type McpToolName,
  type PendingCommand,
} from './contracts';

/**
 * MCP is app-wide: one persistent agent token (see appSettings) reaches every app feature. Agent
 * calls and the shared images, robots, and datasets use the MCP_APP_SESSION key. Scene tools run
 * in a browser scene editor; each open editor connects with its own editor token, and the app key
 * resolves to the editor the user used most recently.
 */
export const MCP_APP_SESSION = 'app';

/** Browsers throttle timers in hidden tabs to about one a minute, so allow a missed beat or so. */
const HEARTBEAT_TIMEOUT = 75_000;
/** How long a reloaded or closed editor tab can come back with the same editor token. */
export const SUSPENDED_SESSION_TTL = 15 * 60_000;
/** A suspended editor still counts as open for this long (a reload), then stops blocking deletes. */
const RELOAD_GRACE = 60_000;
/** How long a tool call waits for the editor's current call before giving up. */
const QUEUE_WAIT = 30_000;
/** A tab that polled this recently is still alive, so a copy of its token must not take over. */
const RESUME_IDLE = 3_000;
const COMMAND_TIMEOUT = 30_000;
/** Simulation (and dataset replay through it) steps physics and renders frames, so it gets longer. */
const LONG_COMMAND_TIMEOUT = 120_000;
const LONG_COMMANDS: ReadonlySet<string> = new Set(['simulate', 'export_scene_bundle']);
/** App tabs poll for navigation requests; one not seen for this long is closed. */
const APP_TAB_TIMEOUT = 10_000;
const NAVIGATION_TIMEOUT = 15_000;
const MAX_EDITORS = 16;
const MAX_APP_TABS = 32;
interface Job {
  pending: PendingCommand;
  expiresAt: number;
  delivered: boolean;
  complete: (result: CommandResult) => void;
}
interface Session {
  editorToken: string;
  lastSeen: number;
  /** Activity order of the last time this tab was visible and focused; agents use the latest. */
  lastActiveAt: number;
  /** Set while the editor tab is gone; the session ends SUSPENDED_SESSION_TTL later. */
  suspendedAt?: number;
  projectId: number | null;
  /** The saved scene open in the editor, as it reports on every poll. */
  scene?: EditorScene;
  job?: Job;
  /** Calls waiting for `job` to finish, in arrival order. */
  waiters: (() => void)[];
  requests: Map<string, { fingerprint: string; result: Promise<CommandResult> }>;
}
interface AppTab {
  lastSeen: number;
  lastActiveAt: number;
}
interface Navigation {
  id: string;
  url: string;
  tabId: string;
  expiresAt: number;
}

const globalBridge = globalThis as typeof globalThis & {
  sceneMcpSessions?: Map<string, Session>;
  sceneMcpDisconnectListeners?: Set<(key: string) => void>;
  sceneMcpAppTabs?: Map<string, AppTab>;
  sceneMcpNavigation?: { current?: Navigation };
  sceneMcpActivity?: { count: number };
};
const sessions = (globalBridge.sceneMcpSessions ??= new Map<string, Session>());
const disconnectListeners = (globalBridge.sceneMcpDisconnectListeners ??= new Set());
const appTabs = (globalBridge.sceneMcpAppTabs ??= new Map<string, AppTab>());
const navigation = (globalBridge.sceneMcpNavigation ??= {});
const activity = (globalBridge.sceneMcpActivity ??= { count: 0 });
/** Increases on every activity report, so the latest wins even within one millisecond. */
const nextActivity = () => ++activity.count;

/**
 * Runs when an editor disconnects or expires (with its editor token), and when MCP is turned off
 * (with MCP_APP_SESSION), so state kept elsewhere is released.
 */
export function onEditorDisconnect(listener: (key: string) => void) {
  disconnectListeners.add(listener);
}

export function mcpEnabled(): boolean {
  return mcpSettings().enabled;
}

/** Turns MCP on or off for the whole app; turning it off disconnects every editor. */
export function setMcpEnabled(enabled: boolean) {
  if (mcpSettings().enabled === enabled) return;
  updateMcpSettings({ enabled });
  if (enabled) return;
  for (const editorToken of [...sessions.keys()]) disconnect(editorToken);
  navigation.current = undefined;
  for (const listener of disconnectListeners) listener(MCP_APP_SESSION);
}

/** The persistent agent token; refreshing it refuses agents still using the old one. */
export function agentToken(): string {
  return mcpSettings().agentToken;
}

export function refreshAgentToken(): string {
  return refreshMcpAgentToken().agentToken;
}

/** The live editor a key reaches: itself for an editor token, the latest active one for the app. */
function editorFor(key: string): Session | undefined {
  prune();
  if (key === MCP_APP_SESSION) {
    if (!mcpEnabled()) return undefined;
    let latest: Session | undefined;
    for (const session of sessions.values()) {
      if (session.suspendedAt !== undefined) continue;
      if (!latest || session.lastActiveAt > latest.lastActiveAt) latest = session;
    }
    return latest;
  }
  const session = sessions.get(key);
  return session && session.suspendedAt === undefined ? session : undefined;
}

/** For the app key: whether MCP is on. For an editor token: whether that editor is connected. */
export function isEditorConnected(key: string): boolean {
  return key === MCP_APP_SESSION ? mcpEnabled() : sessions.has(key);
}

/**
 * The store key for a browser request carrying an editor token: shared images, robots, and
 * datasets belong to the app, not to one editor tab.
 */
export function appKeyForEditor(editorToken: string): string {
  if (!mcpEnabled() || !sessions.has(editorToken))
    throw new Error('MCP connection expired. Turn MCP on again.');
  return MCP_APP_SESSION;
}

/** The project the editor has open; imported robots are saved to it. */
export function editorProjectId(key: string): number | null {
  return editorFor(key)?.projectId ?? null;
}

function prune() {
  const now = Date.now();
  for (const session of sessions.values()) {
    if (session.suspendedAt !== undefined) {
      if (now - session.suspendedAt > SUSPENDED_SESSION_TTL) disconnect(session.editorToken);
    } else if (!session.job && now - session.lastSeen > HEARTBEAT_TIMEOUT) {
      suspendEditor(session.editorToken);
    }
  }
  for (const [tabId, tab] of appTabs) {
    if (now - tab.lastSeen > APP_TAB_TIMEOUT) appTabs.delete(tabId);
  }
  if (navigation.current && navigation.current.expiresAt < now) navigation.current = undefined;
}

/** The editor tab went away (reload, close, lost heartbeat): keep its token for a while. */
export function suspendEditor(editorToken: string) {
  const session = sessions.get(editorToken);
  if (!session || session.suspendedAt !== undefined) return;
  session.job?.complete({
    error: 'Editor disconnected. Read get_scene before attempting another edit.',
  });
  session.suspendedAt = Date.now();
  for (const wake of session.waiters.splice(0)) wake();
}

/** Connects a scene editor tab while MCP is on; `resumeEditorToken` survives a reload. */
export function connectEditor(projectId: number | null = null, resumeEditorToken?: string) {
  prune();
  if (!mcpEnabled()) throw new Error('MCP is off. Turn it on to connect the editor.');
  const previous = resumeEditorToken ? sessions.get(resumeEditorToken) : undefined;
  const now = Date.now();
  if (
    previous &&
    previous.projectId === projectId &&
    (previous.suspendedAt !== undefined || (!previous.job && now - previous.lastSeen > RESUME_IDLE))
  ) {
    previous.suspendedAt = undefined;
    previous.lastSeen = now;
    previous.lastActiveAt = nextActivity();
    return { editorToken: previous.editorToken, resumed: true };
  }
  if (sessions.size >= MAX_EDITORS)
    throw new Error('Too many MCP editors are connected. Close an unused editor tab.');
  const session: Session = {
    editorToken: randomBytes(32).toString('hex'),
    lastSeen: now,
    lastActiveAt: nextActivity(),
    projectId,
    waiters: [],
    requests: new Map(),
  };
  sessions.set(session.editorToken, session);
  return { editorToken: session.editorToken, resumed: false };
}

export function disconnect(editorToken: string) {
  const session = sessions.get(editorToken);
  session?.job?.complete({
    error: 'Editor disconnected. Read get_scene before attempting another edit.',
  });
  if (!sessions.delete(editorToken)) return;
  for (const wake of session?.waiters.splice(0) ?? []) wake();
  for (const listener of disconnectListeners) listener(editorToken);
}

function sameToken(token: string, expected: string): boolean {
  const given = Buffer.from(token);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** The session key for a valid agent token while MCP is on, else null. */
export function authenticateAgent(token: string): string | null {
  return agentSession(token) === 'active' ? MCP_APP_SESSION : null;
}

/** Whether an agent token is valid and MCP is on, valid while MCP is off, or unknown. */
export function agentSession(token: string): 'active' | 'disabled' | null {
  const settings = mcpSettings();
  if (!token || !sameToken(token, settings.agentToken)) return null;
  return settings.enabled ? 'active' : 'disabled';
}

function exposedSet(tools: readonly McpToolName[]) {
  return new Set([...REQUIRED_MCP_TOOLS, ...tools]);
}

/** Sets the tools agents can see and call, for the whole app. */
export function setExposedTools(tools: readonly McpToolName[]) {
  updateMcpSettings({ exposedTools: [...exposedSet(tools)] });
}

/** Tools the user allows agents to see and call; empty while MCP is off or the key is unknown. */
export function exposedTools(key: string): ReadonlySet<McpToolName> {
  if (!mcpEnabled()) return new Set();
  if (key !== MCP_APP_SESSION && !editorFor(key)) return new Set();
  return exposedSet(mcpSettings().exposedTools);
}

/** The saved scene this editor (or the app's active editor) has open; null if never saved. */
export function editorScene(key: string): EditorScene | null {
  if (key === MCP_APP_SESSION) return editorFor(key)?.scene ?? null;
  return sessions.get(key)?.scene ?? null;
}

/** The connected editors, latest active first, for agents to see what the user has open. */
export function connectedEditors() {
  prune();
  const active = editorFor(MCP_APP_SESSION);
  return [...sessions.values()]
    .filter((session) => session.suspendedAt === undefined)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
    .map((session) => ({
      projectId: session.projectId,
      scene: session.scene ?? null,
      active: session === active,
    }));
}

/** Saved scenes open in any editor tab, including tabs that are reloading right now. */
export function openSceneIds(): number[] {
  prune();
  const now = Date.now();
  return [
    ...new Set(
      [...sessions.values()]
        .filter(
          (session) =>
            session.suspendedAt === undefined || now - session.suspendedAt < RELOAD_GRACE,
        )
        .map((session) => session.scene?.sceneId)
        .filter((id): id is number => id !== undefined),
    ),
  ];
}

export function pollEditor(
  editorToken: string,
  completion?: { id: string; result: CommandResult },
  scene?: EditorScene | null,
  active?: boolean,
) {
  prune();
  const session = sessions.get(editorToken);
  if (!mcpEnabled() || !session || session.suspendedAt !== undefined)
    throw new Error('MCP connection expired. Turn MCP on again.');
  session.lastSeen = Date.now();
  if (active) session.lastActiveAt = nextActivity();
  if (scene !== undefined) session.scene = scene ?? undefined;
  if (completion) {
    if (session.job?.pending.id !== completion.id)
      throw new Error('This MCP command expired. Read the scene before retrying.');
    session.job.complete(completion.result);
  }
  if (!session.job || session.job.delivered) return null;
  session.job.delivered = true;
  return {
    ...session.job.pending,
    remainingMs: Math.max(0, session.job.expiresAt - Date.now()),
  };
}

export function dispatchCommand(key: string, command: EditorCommand): Promise<CommandResult> {
  const session = editorFor(key);
  if (!session) {
    return Promise.resolve({
      error: mcpEnabled()
        ? 'No scene editor is open. Call open_scene, or ask the user to open a scene in the browser.'
        : 'MCP is off. Ask the user to turn MCP on in the app.',
    });
  }
  const requestId = 'requestId' in command.input ? command.input.requestId : undefined;
  const fingerprint = JSON.stringify(command);
  if (requestId) {
    const existing = session.requests.get(requestId);
    if (existing) {
      return existing.fingerprint === fingerprint
        ? existing.result
        : Promise.resolve({ error: 'requestId was already used for a different command.' });
    }
  }
  // Calls arriving together (an agent running reads in parallel) take turns instead of failing.
  const result = session.job ? queueCommand(key, session, command) : startJob(session, command);
  if (requestId) {
    if (session.requests.size >= 100) {
      const oldest = session.requests.keys().next().value;
      if (oldest) session.requests.delete(oldest);
    }
    session.requests.set(requestId, { fingerprint, result });
  }
  return result;
}

async function queueCommand(
  key: string,
  first: Session,
  command: EditorCommand,
): Promise<CommandResult> {
  const waitUntil = Date.now() + QUEUE_WAIT;
  let session: Session | undefined = first;
  while (session.job) {
    const current: Session = session;
    const freed = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), Math.max(0, waitUntil - Date.now()));
      current.waiters.push(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
    if (!freed) return { error: 'Editor is busy. Wait for the current tool call to finish.' };
    session = editorFor(key);
    if (!session) {
      return { error: 'Editor disconnected. Read get_scene before attempting another edit.' };
    }
  }
  return startJob(session, command);
}

function startJob(session: Session, command: EditorCommand): Promise<CommandResult> {
  const timeout = LONG_COMMANDS.has(command.tool) ? LONG_COMMAND_TIMEOUT : COMMAND_TIMEOUT;
  const id = randomUUID();
  return new Promise<CommandResult>((resolve) => {
    const timer = setTimeout(() => {
      session.job?.complete({
        error:
          'Editor timed out; the outcome is unknown. Do not blindly retry. Reconnect and inspect the scene.',
      });
      disconnect(session.editorToken);
    }, timeout);
    session.job = {
      pending: { id, command, remainingMs: timeout },
      expiresAt: Date.now() + timeout,
      delivered: false,
      complete: (response) => {
        clearTimeout(timer);
        session.job = undefined;
        resolve(response);
        session.waiters.shift()?.();
      },
    };
  });
}

/**
 * An app tab (any page) checks in; it receives a navigation request aimed at it. Tabs report
 * `active` while visible and focused, so agents steer the tab the user is looking at.
 */
export function pollAppTab(tabId: string, active: boolean): { id: string; url: string } | null {
  prune();
  if (!mcpEnabled()) return null;
  const now = Date.now();
  const tab = appTabs.get(tabId);
  if (!tab && appTabs.size >= MAX_APP_TABS) return null;
  appTabs.set(tabId, {
    lastSeen: now,
    lastActiveAt: active || !tab ? nextActivity() : tab.lastActiveAt,
  });
  const pending = navigation.current;
  if (!pending || pending.tabId !== tabId) return null;
  navigation.current = undefined;
  return { id: pending.id, url: pending.url };
}

/** Asks the most recently active app tab to open an app path; false when no tab is open. */
export function requestNavigation(url: string): boolean {
  prune();
  if (!url.startsWith('/') || url.startsWith('//')) throw new Error('Navigate to an app path.');
  let target: [string, AppTab] | undefined;
  for (const entry of appTabs) {
    if (!target || entry[1].lastActiveAt > target[1].lastActiveAt) target = entry;
  }
  if (!target) return false;
  navigation.current = {
    id: randomUUID(),
    url,
    tabId: target[0],
    expiresAt: Date.now() + NAVIGATION_TIMEOUT,
  };
  return true;
}
