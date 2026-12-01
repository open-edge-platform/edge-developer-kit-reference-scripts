// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import config from '@payload-config';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getPayload } from 'payload';

import { dataPath } from '@mujoco-studio/payload/storage';

import type { RobotImportResult } from '@/lib/scenes/robotImportApi';

import { integrationPath } from './integrationPaths';
import { resolvePythonRunner } from './pythonWorkerProcess';
import { runOneShotProcess } from './runOneShotProcess';
import {
  isRobotImportFile,
  ROBOT_IMPORT_LIMIT_LABELS,
  ROBOT_IMPORT_LIMITS,
  robotFormatOf,
  robotImportFailure,
  robotSlug,
  safeRelativePath,
} from './robotImportFiles';

/** The meshes (STL, OBJ) and textures (PNG, JPEG) a converter writes next to `robot.xml`. */
const OUTPUT_FILE = /^[A-Za-z0-9_-]+\.(stl|obj|png|jpg)$/;
const MIME_TYPES = {
  stl: 'model/stl',
  obj: 'model/obj',
  png: 'image/png',
  jpg: 'image/jpeg',
} as const;
const MANUFACTURER = { usd: 'Imported from USD', mjcf: 'Imported from MJCF' } as const;

interface ConversionInfo {
  name: string;
  entry: string;
  bodies: number;
  joints: number;
  actuators: number;
  floatingBase: boolean;
  meshFiles: number;
  textureFiles?: number;
  warnings: string[];
}

/** A failure the uploader can act on; `status` is the HTTP status a route reports. */
export class RobotImportError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'RobotImportError';
    this.status = status;
  }
}

export interface RobotImportEntry {
  /** Path inside the upload; validated here. */
  path: unknown;
  file: Blob;
}

function numericId(id: string | number): number {
  if (typeof id !== 'number') throw new Error('The saved record has no numeric ID.');
  return id;
}

/**
 * Converts the files of a USD or MJCF robot (`robotic_studio.robot_import`) and saves it as a
 * robot of the project: private mesh and texture assets plus a `robots` record the editor can
 * insert. A failed import saves nothing.
 */
export async function importRobot({
  projectId,
  entries,
  name: requestedName = '',
  entry: requestedEntry = '',
  signal,
}: {
  projectId: number;
  entries: readonly RobotImportEntry[];
  name?: string;
  /** The robot file to use, when the upload holds more than one. */
  entry?: string;
  signal?: AbortSignal;
}): Promise<RobotImportResult> {
  const importId = randomUUID();
  const directory = dataPath('robot-import', importId);
  const created: { assets: number[]; robot: number | null } = { assets: [], robot: null };
  const payload = await getPayload({ config });
  try {
    if (!Number.isInteger(projectId) || projectId < 1) {
      throw new RobotImportError('Choose a project.');
    }
    const project = await payload
      .findByID({ collection: 'projects', id: projectId, depth: 0 })
      .catch(() => null);
    if (!project) throw new RobotImportError('The project does not exist.', 404);

    if (!entries.length) {
      throw new RobotImportError('Choose a ZIP that contains a USD or MJCF robot.');
    }
    if (entries.length > ROBOT_IMPORT_LIMITS.files) {
      throw new RobotImportError(`Choose at most ${ROBOT_IMPORT_LIMITS.files} files.`);
    }

    const source = path.join(directory, 'source');
    await mkdir(source, { recursive: true });
    const seen = new Set<string>();
    const accepted: string[][] = [];
    let totalBytes = 0;
    let written = 0;
    for (const { path: entryPath, file } of entries) {
      const segments = typeof entryPath === 'string' ? safeRelativePath(entryPath) : null;
      if (!segments) throw new RobotImportError('The upload contains an invalid file path.');
      if (!isRobotImportFile(segments)) continue;
      const relative = segments.join('/');
      if (seen.has(relative)) throw new RobotImportError(`"${relative}" was uploaded twice.`);
      seen.add(relative);
      accepted.push(segments);
      totalBytes += file.size;
      if (file.size > ROBOT_IMPORT_LIMITS.fileBytes) {
        throw new RobotImportError(
          `"${relative}" is larger than ${ROBOT_IMPORT_LIMIT_LABELS.fileBytes}.`,
        );
      }
      if (totalBytes > ROBOT_IMPORT_LIMITS.totalBytes) {
        throw new RobotImportError(
          `The robot is larger than ${ROBOT_IMPORT_LIMIT_LABELS.totalBytes}.`,
        );
      }
      const target = path.join(source, ...segments);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, new Uint8Array(await file.arrayBuffer()));
      written++;
    }
    const format = robotFormatOf(accepted);
    if (!written || !format) {
      throw new RobotImportError(
        'The upload has no robot files (USD: .usd, .usda, .usdc, .usdz; MJCF: .xml).',
      );
    }
    const chosenEntry = requestedEntry.trim();
    if (chosenEntry && (!safeRelativePath(chosenEntry) || !seen.has(chosenEntry))) {
      throw new RobotImportError('The chosen robot file is not part of the upload.');
    }

    const runner = resolvePythonRunner(integrationPath(), 'usd');
    const output = path.join(directory, 'output');
    const meshPrefix = `${format}_${importId.slice(0, 8)}_`;
    const conversion = await runOneShotProcess(
      runner.command,
      [
        ...runner.args,
        '-m',
        'robotic_studio.robot_import',
        source,
        output,
        '--format',
        format,
        '--mesh-prefix',
        meshPrefix,
        ...(chosenEntry ? ['--entry', chosenEntry] : []),
      ],
      { cwd: integrationPath(), timeoutMs: 300_000, signal },
    );
    if (conversion.code !== 0) {
      throw new RobotImportError(
        `This ${format.toUpperCase()} robot could not be converted: ${robotImportFailure(conversion.stderr)}`,
        422,
      );
    }

    const info = JSON.parse(
      await readFile(path.join(output, 'robot.json'), 'utf8'),
    ) as ConversionInfo;
    const mjcf = await readFile(path.join(output, 'robot.xml'), 'utf8');
    const assetFiles = (await readdir(output))
      .filter((file) => file !== 'robot.xml' && file !== 'robot.json')
      .sort();
    if (assetFiles.some((file) => !OUTPUT_FILE.test(file))) {
      throw new RobotImportError('The converter produced an unexpected file name.', 500);
    }

    const name = requestedName.trim().slice(0, 120) || info.name;
    for (const filename of assetFiles) {
      const bytes = await readFile(path.join(output, filename));
      const digest = createHash('sha256').update(bytes).digest('hex');
      const extension = filename.slice(filename.lastIndexOf('.') + 1) as keyof typeof MIME_TYPES;
      const isTexture = extension === 'png' || extension === 'jpg';
      const asset = await payload.create({
        collection: 'assets',
        draft: false,
        context: { skipSeededMeshArtifacts: true },
        data: {
          name: `${name} ${filename.replace(/\.[a-z]+$/, '')}`.slice(0, 200),
          kind: isTexture ? 'texture' : 'mesh',
          category: isTexture ? 'general' : 'industrial',
          tags: ['imported-robot', `source:${filename}`, `sha256:${digest}`],
          visibility: 'private',
          robotAsset: true,
          project: projectId,
          ...(isTexture ? {} : { processingStatus: 'uploaded' as const }),
        },
        file: {
          data: bytes,
          mimetype: MIME_TYPES[extension],
          name: filename,
          size: bytes.byteLength,
        },
      });
      created.assets.push(numericId(asset.id));
    }

    const robot = await payload.create({
      collection: 'robots',
      draft: false,
      data: {
        name,
        slug: robotSlug(name, importId.slice(0, 8)),
        description: `Imported from ${info.entry}: ${info.bodies} bodies, ${info.joints} joints, ${info.actuators} actuators.`,
        manufacturer: MANUFACTURER[format],
        mjcf,
        meshes: created.assets,
        tags: [format, 'imported', info.floatingBase ? 'floating-base' : 'fixed-base'],
        project: projectId,
      },
    });
    created.robot = numericId(robot.id);
    return {
      robot: { id: numericId(robot.id), name: robot.name },
      summary: {
        bodies: info.bodies,
        joints: info.joints,
        actuators: info.actuators,
        floatingBase: info.floatingBase,
        meshFiles: info.meshFiles,
        textureFiles: info.textureFiles ?? 0,
      },
      warnings: info.warnings,
    };
  } catch (error) {
    // A half-saved import would leave private meshes no robot lists.
    if (created.robot !== null) {
      await payload.delete({ collection: 'robots', id: created.robot }).catch(() => {});
    } else {
      for (const id of created.assets) {
        await payload.delete({ collection: 'assets', id }).catch(() => {});
      }
    }
    throw error;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
