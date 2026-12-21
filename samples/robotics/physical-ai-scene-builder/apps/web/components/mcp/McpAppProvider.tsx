// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type { McpToolName } from '@/lib/mcp/contracts';
import { randomUuid } from '@/lib/randomUuid';

export interface McpAppSettings {
  enabled: boolean;
  agentToken: string;
  exposedTools: McpToolName[];
  editors: number;
}

interface McpAppContextValue {
  settings: McpAppSettings | null;
  busy: boolean;
  error: string | null;
  update: (patch: {
    enabled?: boolean;
    tools?: McpToolName[];
    refreshToken?: true;
  }) => Promise<void>;
  /** An editor with unsaved changes asks before an agent opens another page. */
  setUnsavedChanges: (unsaved: boolean) => void;
}

const McpAppContext = createContext<McpAppContextValue | null>(null);
const TAB_ID_KEY = 'mcp-app-tab';
const POLL_ENABLED_MS = 2_000;
const POLL_DISABLED_MS = 5_000;

/** Per tab (sessionStorage), so a reload keeps the tab's identity but a copied tab does not. */
function tabId(): string {
  try {
    const stored = window.sessionStorage.getItem(TAB_ID_KEY);
    if (stored && /^[0-9a-f-]{36}$/.test(stored)) return stored;
    const created = randomUuid();
    window.sessionStorage.setItem(TAB_ID_KEY, created);
    return created;
  } catch {
    return randomUuid();
  }
}

export function tabIsActive(): boolean {
  return document.visibilityState === 'visible' && document.hasFocus();
}

/**
 * App-wide MCP state for every page: the on/off switch, the persistent agent token, and the exposed
 * tools. While MCP is on, the tab checks in so agents can open projects and scenes in it.
 */
export function McpAppProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [settings, setSettings] = useState<McpAppSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsavedRef = useRef(false);

  const update = useCallback(
    async (patch: { enabled?: boolean; tools?: McpToolName[]; refreshToken?: true } = {}) => {
      const changing = Object.keys(patch).length > 0;
      if (changing) setBusy(true);
      try {
        const response = await fetch('/api/mcp/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not update MCP.');
        setSettings(body);
        setError(null);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Could not update MCP.');
      } finally {
        if (changing) setBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    update().catch(() => undefined);
  }, [update]);

  const enabled = settings?.enabled ?? false;
  const loaded = settings !== null;
  useEffect(() => {
    if (!loaded) return;
    const id = tabId();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function poll() {
      try {
        const response = await fetch('/api/mcp/app', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tabId: id, active: tabIsActive() }),
          signal: controller.signal,
        });
        const body = await response.json();
        if (stopped || !response.ok) return;
        // Another tab turned MCP on or off.
        if (body.enabled !== enabled) update().catch(() => undefined);
        const url: unknown = body.navigation?.url;
        if (
          typeof url === 'string' &&
          url.startsWith('/') &&
          !url.startsWith('//') &&
          (!unsavedRef.current ||
            window.confirm('An AI agent wants to open another scene. Discard unsaved changes?'))
        ) {
          router.push(url);
        }
      } catch (reason) {
        if (!stopped) console.warn('MCP app poll failed.', reason);
      } finally {
        if (!stopped)
          timer = setTimeout(() => void poll(), enabled ? POLL_ENABLED_MS : POLL_DISABLED_MS);
      }
    }
    poll().catch(() => undefined);
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, loaded, router, update]);

  const setUnsavedChanges = useCallback((unsaved: boolean) => {
    unsavedRef.current = unsaved;
  }, []);

  const value = useMemo(
    () => ({ settings, busy, error, update, setUnsavedChanges }),
    [settings, busy, error, update, setUnsavedChanges],
  );
  return <McpAppContext.Provider value={value}>{children}</McpAppContext.Provider>;
}

export function useMcpApp(): McpAppContextValue {
  const context = useContext(McpAppContext);
  if (!context) throw new Error('useMcpApp needs McpAppProvider.');
  return context;
}
