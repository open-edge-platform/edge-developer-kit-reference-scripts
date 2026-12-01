// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export const ROBOT_IMPORT_LIMITS = {
  files: 2000,
  fileBytes: 512 * 1024 * 1024,
  totalBytes: 1024 * 1024 * 1024,
} as const;

function sizeLabel(bytes: number): string {
  const megabytes = bytes / 1024 ** 2;
  return megabytes < 1024 ? `${megabytes} MB` : `${megabytes / 1024} GB`;
}

/** The size limits as shown in messages. */
export const ROBOT_IMPORT_LIMIT_LABELS = {
  fileBytes: sizeLabel(ROBOT_IMPORT_LIMITS.fileBytes),
  totalBytes: sizeLabel(ROBOT_IMPORT_LIMITS.totalBytes),
} as const;

const USD_EXTENSIONS = new Set(['usd', 'usda', 'usdc', 'usdz']);
const MJCF_EXTENSIONS = new Set(['xml', 'mjcf']);
// USD textures are not imported; the meshes and images are what the MJCF converter keeps.
const ACCEPTED_EXTENSIONS = new Set([
  ...USD_EXTENSIONS,
  ...MJCF_EXTENSIONS,
  'obj',
  'stl',
  'png',
  'jpg',
  'jpeg',
]);

export type RobotFormat = 'usd' | 'mjcf';

export const ZIP_EXTENSION = /\.zip$/i;

function extensionOf(segments: readonly string[]): string {
  return segments.at(-1)?.split('.').at(-1)?.toLowerCase() ?? '';
}

export function isMjcfFile(segments: readonly string[]): boolean {
  return MJCF_EXTENSIONS.has(extensionOf(segments));
}

/** USD when any layer is present (an Isaac robot may ship MJCF next to it), else MJCF; null for neither. */
export function robotFormatOf(paths: readonly (readonly string[])[]): RobotFormat | null {
  const extensions = paths.map(extensionOf);
  if (extensions.some((extension) => USD_EXTENSIONS.has(extension))) return 'usd';
  if (extensions.some((extension) => MJCF_EXTENSIONS.has(extension))) return 'mjcf';
  return null;
}

/** The path segments of an uploaded file, or null when the path could leave the upload. */
export function safeRelativePath(value: string): string[] | null {
  // eslint-disable-next-line no-control-regex -- control characters never belong in a file name
  if (!value || value.length > 400 || /[\\:\x00-\x1f]/.test(value) || value.startsWith('/')) {
    return null;
  }
  const segments = value.split('/');
  return segments.some((segment) => !segment || segment === '.' || segment === '..')
    ? null
    : segments;
}

/** Whether an uploaded file can be part of a robot (hidden and macOS metadata files cannot). */
export function isRobotImportFile(segments: readonly string[]): boolean {
  if (segments.some((segment) => segment.startsWith('.') || segment === '__MACOSX')) return false;
  return ACCEPTED_EXTENSIONS.has(extensionOf(segments));
}

/** The last line of a failed converter run, without its `robot-import:` tag. */
export function robotImportFailure(stderr: string): string {
  const line = stderr.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? 'unknown error';
  return line.replace(/^robot-import:\s*/, '');
}

export function robotSlug(name: string, suffix: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'robot'}-${suffix}`;
}
