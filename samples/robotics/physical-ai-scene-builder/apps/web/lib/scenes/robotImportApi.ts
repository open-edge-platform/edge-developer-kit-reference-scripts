// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { unzipSync, type UnzipFileFilter } from 'fflate';

import {
  isMjcfFile,
  isRobotImportFile,
  ROBOT_IMPORT_LIMIT_LABELS,
  ROBOT_IMPORT_LIMITS,
  safeRelativePath,
  ZIP_EXTENSION,
} from '../process/robotImportFiles';

export interface RobotImportFile {
  /** Path inside the ZIP, with `/` separators. */
  path: string;
  file: Blob;
}

export interface RobotImportSelection {
  files: RobotImportFile[];
  /** The ZIP's name without its extension, for a default robot name. */
  label: string;
  /** Set, with no `files`, when the ZIP holds several robots, like a whole MuJoCo Menagerie. */
  models?: string[];
}

export interface RobotImportResult {
  robot: { id: number; name: string };
  summary: {
    bodies: number;
    joints: number;
    actuators: number;
    floatingBase: boolean;
    meshFiles: number;
    textureFiles?: number;
  };
  warnings: string[];
}

function readZip(zip: File, bytes: Uint8Array, filter: UnzipFileFilter) {
  try {
    return unzipSync(bytes, { filter });
  } catch (error) {
    if (error instanceof RangeError) throw error;
    throw new Error(`"${zip.name}" is not a valid ZIP file.`);
  }
}

/**
 * The robot folders of a ZIP that holds several (a MuJoCo Menagerie download): the folders that
 * directly contain an MJCF file, below an optional wrapping folder. Null for a single robot.
 */
function robotFolders(paths: readonly string[]): string[] | null {
  let parts = paths
    .map((path) => safeRelativePath(path))
    .filter((segments): segments is string[] => segments !== null && isRobotImportFile(segments));
  while (parts.length > 1 && parts.every((p) => p.length >= 2 && p[0] === parts[0][0])) {
    parts = parts.map((p) => p.slice(1));
  }
  if (parts.some((p) => p.length === 1 && isMjcfFile(p))) return null;
  const models = new Set(parts.filter((p) => p.length === 2 && isMjcfFile(p)).map((p) => p[0]));
  return models.size > 1 ? [...models].sort() : null;
}

/** The robot files of a ZIP. A wrapping folder stays in their paths; the server searches. */
export async function selectionFromZip(zip: File): Promise<RobotImportSelection> {
  const label = zip.name.replace(ZIP_EXTENSION, '');
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const paths: string[] = [];
  // Lists the paths without inflating anything, so a whole Menagerie is rejected quickly.
  readZip(zip, bytes, (file) => {
    if (!file.name.endsWith('/')) paths.push(file.name);
    return false;
  });
  const models = robotFolders(paths);
  if (models) return { files: [], label, models };

  let totalBytes = 0;
  const contents = readZip(zip, bytes, (file) => {
    if (file.name.endsWith('/')) return false;
    const segments = safeRelativePath(file.name);
    if (!segments || !isRobotImportFile(segments)) return false;
    totalBytes += file.originalSize;
    if (file.originalSize > ROBOT_IMPORT_LIMITS.fileBytes) {
      throw new RangeError(`"${file.name}" is larger than ${ROBOT_IMPORT_LIMIT_LABELS.fileBytes}.`);
    }
    if (totalBytes > ROBOT_IMPORT_LIMITS.totalBytes) {
      throw new RangeError(`The ZIP expands to more than ${ROBOT_IMPORT_LIMIT_LABELS.totalBytes}.`);
    }
    return true;
  });
  const files = Object.entries(contents).map(([path, data]) => {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return { path, file: new Blob([copy]) };
  });
  if (files.length > ROBOT_IMPORT_LIMITS.files) {
    throw new Error(`Choose a robot with at most ${ROBOT_IMPORT_LIMITS.files} files.`);
  }
  return { files, label };
}

/** A display name for the robot from the ZIP it came from. */
export function defaultRobotName(label: string): string {
  return label.replace(/[_-]+/g, ' ').trim() || 'Imported robot';
}

/** Converts the files on the server and saves the robot to the project. */
export async function importRobotFiles({
  projectId,
  files,
  name,
}: {
  projectId: number;
  files: readonly RobotImportFile[];
  name: string;
}): Promise<RobotImportResult> {
  const body = new FormData();
  body.set('projectId', String(projectId));
  body.set('name', name);
  body.set('paths', JSON.stringify(files.map((entry) => entry.path)));
  for (const entry of files) body.append('files', entry.file, entry.path.split('/').at(-1));
  const response = await fetch('/api/robots/import', { method: 'POST', body });
  const result = (await response.json().catch(() => null)) as
    RobotImportResult | { errors?: { message?: string }[] } | null;
  if (!response.ok || !result || !('robot' in result)) {
    const message =
      result && 'errors' in result ? result.errors?.find((error) => error.message)?.message : null;
    throw new Error(message ?? `The robot could not be imported (status ${response.status}).`);
  }
  return result;
}
