// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { dataPath } from '@mujoco-studio/payload/storage';

import {
  DEFAULT_EXPOSED_TOOLS,
  MCP_TOOL_NAMES,
  MCP_TOOLS_ADDED_WITH_KNOWN_TOOLS,
  type McpToolName,
} from './contracts';

/**
 * App-wide MCP settings, kept in the data directory so the agent token survives restarts and
 * MCP stays on or off as the user left it. The file holds a secret, so it is private (0600).
 */
export interface McpAppSettings {
  enabled: boolean;
  agentToken: string;
  exposedTools: McpToolName[];
}

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const toolNames = z
  .array(z.string())
  .max(200)
  .transform((names) =>
    names.filter((name): name is McpToolName => MCP_TOOL_NAMES.includes(name as McpToolName)),
  );
const settingsSchema = z.object({
  enabled: z.boolean(),
  agentToken: z.string().regex(TOKEN_PATTERN),
  // Tools renamed or removed in a later version are dropped rather than invalidating the token.
  exposedTools: toolNames,
  // Every tool the user could choose from when the file was saved.
  knownTools: toolNames.optional(),
});

/** Exposes default tools a newer version added, keeping the user's choices for known ones. */
export function withNewTools(
  exposedTools: readonly McpToolName[],
  knownTools: readonly McpToolName[] | undefined,
): McpToolName[] {
  const known = new Set(
    knownTools ?? MCP_TOOL_NAMES.filter((name) => !MCP_TOOLS_ADDED_WITH_KNOWN_TOOLS.includes(name)),
  );
  return [
    ...exposedTools,
    ...DEFAULT_EXPOSED_TOOLS.filter((name) => !known.has(name) && !exposedTools.includes(name)),
  ];
}

const globalSettings = globalThis as typeof globalThis & { mcpAppSettings?: McpAppSettings };

function newToken(): string {
  return randomBytes(32).toString('hex');
}

/** The settings file, or null when the data directory is not configured (memory only). */
function settingsFile(): string | null {
  try {
    const file = dataPath('mcp', 'settings.json');
    return path.isAbsolute(file) ? file : null;
  } catch {
    return null;
  }
}

function load(): McpAppSettings {
  const file = settingsFile();
  if (file) {
    try {
      const parsed = settingsSchema.safeParse(
        JSON.parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8')),
      );
      if (parsed.success) {
        const { knownTools, ...settings } = parsed.data;
        const exposedTools = withNewTools(settings.exposedTools, knownTools);
        const loaded = { ...settings, exposedTools };
        if (knownTools?.length !== MCP_TOOL_NAMES.length) save(loaded);
        return loaded;
      }
    } catch {
      // Missing or unreadable: start with defaults and a new token.
    }
  }
  const settings: McpAppSettings = {
    enabled: false,
    agentToken: newToken(),
    exposedTools: [...DEFAULT_EXPOSED_TOOLS],
  };
  save(settings);
  return settings;
}

function save(settings: McpAppSettings): void {
  const file = settingsFile();
  if (!file) return;
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.tmp`;
    const contents = { ...settings, knownTools: MCP_TOOL_NAMES };
    writeFileSync(temporary, `${JSON.stringify(contents, null, 2)}\n`, { mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, file);
  } catch (error) {
    console.error('Could not save the MCP settings; they last until the app restarts.', error);
  }
}

export function mcpSettings(): McpAppSettings {
  return (globalSettings.mcpAppSettings ??= load());
}

export function updateMcpSettings(
  patch: Partial<Pick<McpAppSettings, 'enabled' | 'exposedTools'>>,
): McpAppSettings {
  const next = { ...mcpSettings(), ...patch };
  globalSettings.mcpAppSettings = next;
  save(next);
  return next;
}

/** Issues a new agent token; agents using the old one are refused from now on. */
export function refreshMcpAgentToken(): McpAppSettings {
  const next = { ...mcpSettings(), agentToken: newToken() };
  globalSettings.mcpAppSettings = next;
  save(next);
  return next;
}
