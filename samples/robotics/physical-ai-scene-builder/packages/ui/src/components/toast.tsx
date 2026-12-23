// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { useEffect } from 'react';

import { cn } from '../lib/utils';

export type ToastTone = 'error' | 'warning' | 'info' | 'success';

/** A short outcome message that disappears on its own; use a notice dialog when it must be read. */
export interface Toast {
  tone: ToastTone;
  message: string;
  /** Milliseconds before it closes. Defaults by tone; 0 keeps it until dismissed. */
  durationMs?: number;
}

export interface ActiveToast extends Toast {
  id: number;
}

const TONES: Record<ToastTone, { icon: typeof Info; text: string; border: string; ms: number }> = {
  success: { icon: CircleCheck, text: 'text-success', border: 'border-l-success', ms: 5_000 },
  info: { icon: Info, text: 'text-info', border: 'border-l-info', ms: 5_000 },
  warning: { icon: TriangleAlert, text: 'text-warning', border: 'border-l-warning', ms: 9_000 },
  error: { icon: CircleAlert, text: 'text-danger', border: 'border-l-danger', ms: 12_000 },
};

function ToastItem({ toast, onDismiss }: { toast: ActiveToast; onDismiss: (id: number) => void }) {
  const tone = TONES[toast.tone];
  const Icon = tone.icon;
  const { id } = toast;
  const durationMs = toast.durationMs ?? tone.ms;
  useEffect(() => {
    if (durationMs <= 0) return;
    const timer = window.setTimeout(() => onDismiss(id), durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, id, onDismiss]);

  return (
    <div
      role={toast.tone === 'error' || toast.tone === 'warning' ? 'alert' : 'status'}
      className={cn(
        'pointer-events-auto flex items-start gap-2 border border-l-2 border-border bg-surface-raised px-3 py-2 shadow-2xl',
        tone.border,
      )}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', tone.text)} aria-hidden="true" />
      <p className="min-w-0 flex-1 text-xs leading-relaxed text-foreground">{toast.message}</p>
      <button
        type="button"
        aria-label="Dismiss notification"
        className="shrink-0 text-muted outline-none transition-colors hover:text-foreground focus-visible:text-foreground"
        onClick={() => onDismiss(id)}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** Stack of toasts in the bottom-right corner, newest last. */
export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: readonly ActiveToast[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
