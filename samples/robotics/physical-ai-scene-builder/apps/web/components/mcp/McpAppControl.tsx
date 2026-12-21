// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { Button, cn, copyText, Dialog } from '@mujoco-studio/ui';
import { Check, ChevronRight, Copy, Lock, RefreshCw, Settings2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { ToggleSwitch } from '@/components/editor/ToggleSwitch';
import { renderAgentPrompt } from '@/lib/mcp/clients';
import {
  MCP_TOOL_GROUPS,
  MCP_TOOL_NAMES,
  MCP_TOOL_SUMMARIES,
  OPT_IN_MCP_TOOLS,
  REQUIRED_MCP_TOOLS,
  type McpToolName,
} from '@/lib/mcp/contracts';

import { useMcpApp } from './McpAppProvider';

export interface McpStatus {
  label: string;
  /** Tailwind background class for the status dot. */
  color: string;
  pulse?: boolean;
}

/**
 * The app-wide MCP switch and settings, shown on every page. The agent token stays the same until
 * the user refreshes it. The scene editor adds its sections (shared files, replication) as children.
 */
export function McpAppControl({
  status: editorStatus,
  note,
  children,
  className,
}: {
  /** Overrides the app status, for the editor's connection state. */
  status?: McpStatus;
  note?: string;
  children?: ReactNode;
  className?: string;
}) {
  const { settings, busy, error, update } = useMcpApp();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<'token' | 'prompt' | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(new Set());
  const enabled = settings?.enabled ?? false;
  const exposedTools = settings?.exposedTools ?? [];

  const status: McpStatus = busy
    ? { label: 'Updating', color: 'bg-yellow-400', pulse: true }
    : error
      ? { label: 'Error', color: 'bg-red-400' }
      : !enabled
        ? { label: 'Off', color: 'bg-white' }
        : (editorStatus ?? { label: 'Ready', color: 'bg-green-400' });

  const prompt = renderAgentPrompt(
    `${typeof window === 'undefined' ? '' : window.location.origin}/api/mcp`,
    settings?.agentToken ?? '',
  );

  async function copy(value: string, kind: 'token' | 'prompt') {
    try {
      await copyText(value);
      setCopied(kind);
      setCopyError(null);
    } catch {
      setCopyError('Copy failed. Select and copy the field manually.');
    }
  }

  function toggle() {
    setCopied(null);
    setCopyError(null);
    if (!enabled) setOpen(true);
    update({ enabled: !enabled }).catch(() => undefined);
  }

  function refreshToken() {
    if (
      !window.confirm(
        'Issue a new MCP token? Agents using the current token stop working until you give them the new one.',
      )
    )
      return;
    setCopied(null);
    update({ refreshToken: true }).catch(() => undefined);
  }

  function toggleTool(name: McpToolName) {
    const next = exposedTools.includes(name)
      ? exposedTools.filter((tool) => tool !== name)
      : MCP_TOOL_NAMES.filter((tool) => tool === name || exposedTools.includes(tool));
    update({ tools: next }).catch(() => undefined);
  }

  function toggleGroup(tools: readonly McpToolName[], expose: boolean) {
    const next = MCP_TOOL_NAMES.filter((tool) =>
      tools.includes(tool) ? expose : exposedTools.includes(tool),
    );
    update({ tools: next }).catch(() => undefined);
  }

  function toggleExpanded(label: string) {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (!next.delete(label)) next.add(label);
      return next;
    });
  }

  return (
    <>
      <div
        role="group"
        aria-label="MCP server"
        className={cn('flex shrink-0 items-center gap-2', className)}
      >
        <button
          type="button"
          aria-label="MCP settings"
          aria-haspopup="dialog"
          aria-expanded={open}
          title={`MCP: ${status.label}`}
          onClick={() => setOpen(true)}
          className="flex h-7 items-center gap-1.5 rounded px-1 text-[11px] text-muted outline-none transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <span
            role="status"
            aria-label={`MCP status: ${status.label}`}
            className={cn('size-1.5 rounded-full', status.color, status.pulse && 'animate-pulse')}
          />
          <span className="font-medium tracking-wide">MCP</span>
          <Settings2 className="size-3" />
        </button>
        <ToggleSwitch
          checked={enabled}
          disabled={busy || !settings}
          label="MCP server"
          title={`MCP: ${status.label}`}
          onToggle={toggle}
        />
      </div>
      <Dialog
        open={open}
        className="max-h-[90vh] max-w-xl overflow-y-auto"
        title="MCP"
        description="Let a trusted AI agent use Scene Builder: projects, scenes, and the open scene editor."
        onClose={() => setOpen(false)}
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between rounded border border-border bg-surface-raised px-3 py-2.5">
            <span className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', status.color)} />
              {status.label}
            </span>
            <ToggleSwitch
              checked={enabled}
              disabled={busy || !settings}
              label="Enable MCP"
              onToggle={toggle}
            />
          </div>
          {settings && enabled && (
            <>
              <label className="block">
                <span className="mb-1.5 flex items-center justify-between text-muted">
                  <span>Token · stays the same until you refresh it</span>
                  <span className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[11px]"
                      onClick={() => void copy(settings.agentToken, 'token')}
                    >
                      {copied === 'token' ? <Check /> : <Copy />}
                      {copied === 'token' ? 'Copied' : 'Copy'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[11px]"
                      disabled={busy}
                      onClick={refreshToken}
                    >
                      <RefreshCw />
                      Refresh
                    </Button>
                  </span>
                </span>
                <input
                  aria-label="MCP connection token"
                  type="password"
                  readOnly
                  value={settings.agentToken}
                  className="mt-1 w-full border border-border bg-surface-raised p-2 font-mono"
                  onFocus={(event) => event.target.select()}
                />
              </label>
              <div className="flex items-center justify-between gap-2 text-muted">
                <span className="min-w-0">
                  <span className="block text-foreground">Agent prompt</span>
                  <span className="block">
                    Paste into the chat of your coding agent (VS Code, Cursor, Claude Code, Codex,
                    and others).
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 shrink-0 text-[11px]"
                  onClick={() => void copy(prompt, 'prompt')}
                >
                  {copied === 'prompt' ? <Check /> : <Copy />}
                  {copied === 'prompt' ? 'Copied' : 'Copy prompt'}
                </Button>
              </div>
              <p className="text-yellow-300">
                Contains the token. Paste it only into an agent you trust.
              </p>
              <details className="rounded border border-border bg-surface-raised">
                <summary className="cursor-pointer px-3 py-2 text-muted">Prompt preview</summary>
                <textarea
                  aria-label="Agent prompt"
                  readOnly
                  value={prompt}
                  rows={Math.min(
                    // Count wrapped lines too (~72 mono characters fit the dialog width).
                    prompt
                      .split('\n')
                      .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 72)), 1),
                    22,
                  )}
                  className="w-full border border-border bg-surface-raised p-2 font-mono"
                  onFocus={(event) => event.target.select()}
                />
              </details>
              <p className="text-muted">
                {settings.editors
                  ? `${settings.editors} scene editor${settings.editors === 1 ? '' : 's'} connected. Scene tools act on the one you used last.`
                  : 'No scene editor is open. Agents can still manage projects and scenes, and open a scene in this browser.'}
              </p>
              {children}
            </>
          )}
          {settings && (
            <fieldset className="rounded border border-border">
              <legend className="px-1 text-muted">
                Agent tools · {exposedTools.length} of {MCP_TOOL_NAMES.length} exposed
              </legend>
              <ul className="divide-y divide-border">
                {MCP_TOOL_GROUPS.map(({ label, tools }) => {
                  const expanded = expandedGroups.has(label);
                  const isOn = (tool: McpToolName) =>
                    REQUIRED_MCP_TOOLS.includes(tool) || exposedTools.includes(tool);
                  const onCount = tools.filter(isOn).length;
                  const listId = `mcp-tools-${label.replace(/\W+/g, '-').toLowerCase()}`;
                  return (
                    <li key={label}>
                      <div className="flex items-center justify-between gap-3 px-3 py-2">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={listId}
                          onClick={() => toggleExpanded(label)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60"
                        >
                          <ChevronRight
                            className={cn(
                              'size-3 shrink-0 transition-transform',
                              expanded && 'rotate-90',
                            )}
                          />
                          <span className="font-medium">{label}</span>
                          <span className="text-[11px] text-muted">
                            {onCount}/{tools.length}
                          </span>
                        </button>
                        <ToggleSwitch
                          checked={onCount === tools.length}
                          disabled={busy}
                          label={`Expose all ${label} tools`}
                          onToggle={() => toggleGroup(tools, onCount !== tools.length)}
                        />
                      </div>
                      {expanded && (
                        <ul id={listId} className="border-t border-border bg-surface-raised/40">
                          {tools.map((name) => {
                            const required = REQUIRED_MCP_TOOLS.includes(name);
                            return (
                              <li
                                key={name}
                                className="flex items-center justify-between gap-3 py-1.5 pl-7 pr-3"
                              >
                                <span
                                  className="flex min-w-0 items-center gap-2"
                                  title={MCP_TOOL_SUMMARIES[name]}
                                >
                                  <span className="shrink-0 font-mono">{name}</span>
                                  {required && (
                                    <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-muted">
                                      <Lock className="size-2.5" />
                                      required
                                    </span>
                                  )}
                                  {OPT_IN_MCP_TOOLS.includes(name) && (
                                    <span className="shrink-0 rounded border border-border px-1 text-[10px] text-muted">
                                      opt-in
                                    </span>
                                  )}
                                  <span className="truncate text-[11px] text-muted">
                                    {MCP_TOOL_SUMMARIES[name]}
                                  </span>
                                </span>
                                <ToggleSwitch
                                  checked={isOn(name)}
                                  disabled={required || busy}
                                  label={`Expose ${name}`}
                                  title={
                                    required
                                      ? 'Required: agents need it to find and edit the open scene.'
                                      : undefined
                                  }
                                  onToggle={() => toggleTool(name)}
                                />
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
          {note && <p>{note}</p>}
          {(error || copyError) && (
            <p role="alert" className="text-danger">
              {error || copyError}
            </p>
          )}
        </div>
      </Dialog>
    </>
  );
}
