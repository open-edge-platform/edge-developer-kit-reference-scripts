// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { useMutation } from '@tanstack/react-query';
import { FileUp, Upload, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { Button, cn } from '@mujoco-studio/ui';

import { ZIP_EXTENSION } from '@/lib/process/robotImportFiles';
import {
  defaultRobotName,
  importRobotFiles,
  selectionFromZip,
  type RobotImportResult,
  type RobotImportSelection,
} from '@/lib/scenes/robotImportApi';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'The robot could not be imported.';
}

export function RobotUploadDialog({
  projectId,
  onClose,
  onImported,
}: {
  projectId: number;
  onClose: () => void;
  onImported: (result: RobotImportResult) => void | Promise<void>;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [zip, setZip] = useState<File | null>(null);
  const [selection, setSelection] = useState<RobotImportSelection | null>(null);
  const [robotName, setRobotName] = useState('');
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const importRobot = useMutation({
    mutationFn: (current: { selection: RobotImportSelection; name: string }) =>
      importRobotFiles({ projectId, files: current.selection.files, name: current.name }),
    onSuccess: async (result) => {
      await onImported(result);
      onClose();
    },
  });
  const isPending = importRobot.isPending;

  const clear = () => {
    importRobot.reset();
    setZip(null);
    setSelection(null);
    setSelectionError(null);
  };
  const choose = async (files: File[]) => {
    clear();
    if (files.length !== 1 || !ZIP_EXTENSION.test(files[0].name)) {
      setSelectionError('Choose a single robot ZIP file.');
      return;
    }
    const [file] = files;
    try {
      const next = await selectionFromZip(file);
      if (next.models) {
        setSelectionError('This ZIP holds several robots. Upload a ZIP with one robot.');
      } else if (!next.files.length) {
        setSelectionError('The ZIP has no robot files.');
      } else {
        setZip(file);
        setSelection(next);
        setRobotName(defaultRobotName(next.label));
      }
    } catch (error) {
      setSelectionError(errorText(error));
    }
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!isPending) choose([...event.dataTransfer.files]).catch(() => undefined);
  };
  const error = selectionError ?? (importRobot.isError ? errorText(importRobot.error) : null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isPending) onClose();
      }}
    >
      <section
        className="max-h-[calc(100vh-2rem)] w-full max-w-md overflow-y-auto border border-border bg-surface shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-robot-title"
      >
        <header className="flex items-start justify-between border-b border-border px-4 py-3">
          <div>
            <h2 id="upload-robot-title" className="text-sm font-medium text-foreground">
              Upload robot
            </h2>
            <p className="mt-1 text-[11px] leading-4 text-muted">
              Choose a ZIP of a USD or MJCF robot.
            </p>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClose}
            disabled={isPending}
            title="Close upload form"
          >
            <X />
          </Button>
        </header>
        <form
          className="space-y-4 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!selection || isPending) return;
            importRobot.mutate({ selection, name: robotName.trim() });
          }}
        >
          <div
            role="group"
            aria-label="Robot ZIP drop zone"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'min-w-0 border border-dashed border-border bg-surface-raised p-3 text-center',
              dragging && 'border-accent',
            )}
          >
            <Upload className="mx-auto size-4 text-muted" />
            <p className="mt-2 text-xs text-muted-foreground">Drop a robot ZIP here</p>
            {zip && (
              <div className="mt-2 flex min-w-0 items-center gap-2 text-left">
                <FileUp className="size-4 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {zip.name}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={clear}
                  disabled={isPending}
                  title="Remove selected file"
                >
                  <X />
                </Button>
              </div>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2 w-full"
              disabled={isPending}
              onClick={() => fileInput.current?.click()}
            >
              <FileUp />
              {zip ? 'Change ZIP' : 'Select ZIP'}
            </Button>
            <input
              ref={fileInput}
              className="hidden"
              type="file"
              aria-label="Robot ZIP"
              accept=".zip"
              onChange={(event) => {
                const files = [...(event.currentTarget.files ?? [])];
                event.currentTarget.value = '';
                if (files.length) choose(files).catch(() => undefined);
              }}
            />
          </div>

          <label className="block text-[11px] text-muted">
            Robot name
            <input
              value={robotName}
              onChange={(event) => setRobotName(event.target.value)}
              maxLength={120}
              required
              disabled={!selection || isPending}
              className="mt-1 h-8 w-full border border-border bg-surface-raised px-2 text-xs text-foreground outline-none focus:border-accent disabled:opacity-50"
            />
          </label>

          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!selection || isPending}>
              <FileUp />
              {isPending ? 'Converting robot' : 'Upload robot'}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
