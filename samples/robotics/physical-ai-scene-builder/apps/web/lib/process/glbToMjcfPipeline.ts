// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createMeshThumbnailSvg } from '@mujoco-studio/payload/mesh-metadata';
import { dataPath } from '@mujoco-studio/payload/storage';

import { glb2objPath, integrationPath } from '@/lib/process/integrationPaths';
import { Obj2MjcfError, runObj2Mjcf } from '@/lib/process/obj2mjcf';
import { saveObjectModelAsset } from '@/lib/process/objectModelAsset';
import { resolvePythonRunner, type PythonRunner } from '@/lib/process/pythonWorkerProcess';
import { runOneShotProcess } from '@/lib/process/runOneShotProcess';
import type { AssetCategory } from '@/lib/scenes/assetsApi';
import { objectModelAssetName } from '@/lib/scenes/imageTo3dApi';

export const MAX_GLB_BYTES = 200 * 1024 * 1024;

export const STEP_TIMEOUT_MS = 120_000;

export interface ObjectModelOutcome {
  assetId: string;
  mjcf: string;
  files: string[];
  libraryAssetId: number | null;
  libraryError: string | null;
}

export function lastLine(text: string): string {
  return text.trim().split(/\r?\n/).filter(Boolean).at(-1) || 'unknown error';
}

export function uploadCategory(value: unknown): AssetCategory {
  return value === 'furniture' || value === 'industrial' || value === 'terrain' || value === 'props'
    ? value
    : 'general';
}

/**
 * Turns a GLB already on disk into an MJCF object that keeps its colours and textures: GLB to
 * OBJ + MTL + textures (`services/glb2obj`) under `directory`, then `obj2mjcf`, then a library
 * save. `runner` must provide `trimesh` and `obj2mjcf` (the `integrations/python` environment).
 * The caller owns `directory` and removes it on failure.
 */
export async function convertGlbToObjectModel({
  glbPath,
  directory,
  bundleId,
  runner,
  source,
  name,
  fallbackName,
  category,
  tag,
  signal,
}: {
  glbPath: string;
  directory: string;
  bundleId: string;
  runner: PythonRunner;
  /** What the user uploaded, for error messages: "GLB" or "USD asset". */
  source: string;
  name?: string;
  fallbackName: string;
  category?: unknown;
  tag: string;
  signal?: AbortSignal;
}): Promise<Omit<ObjectModelOutcome, 'assetId'>> {
  const glb2obj = await runOneShotProcess(
    runner.command,
    [
      ...runner.args,
      path.join(glb2objPath(), 'convert.py'),
      glbPath,
      path.join(directory, 'model.obj'),
    ],
    { cwd: integrationPath(), timeoutMs: STEP_TIMEOUT_MS, signal },
  );
  if (glb2obj.code !== 0) {
    throw new Obj2MjcfError(
      `glb2obj could not convert this ${source}: ${lastLine(glb2obj.stderr)}`,
      422,
    );
  }

  const { mjcf, files } = await runObj2Mjcf(directory, integrationPath(), undefined, signal);

  // Saving to the library lets the object be placed again without converting it again; the
  // converted files stay usable for this placement even if saving fails.
  let libraryAssetId: number | null = null;
  let libraryError: string | null = null;
  try {
    const { svg } = createMeshThumbnailSvg(new Uint8Array(await readFile(glbPath)), 'asset.glb');
    libraryAssetId = await saveObjectModelAsset({
      bundleId,
      name: name?.trim().slice(0, 120) || objectModelAssetName(fallbackName),
      category: uploadCategory(category),
      conversion: { mjcf, files },
      preview: svg ? new TextEncoder().encode(svg) : null,
      tags: [tag],
    });
  } catch (error) {
    libraryError = error instanceof Error ? error.message : String(error);
  }
  return { mjcf, files, libraryAssetId, libraryError };
}

/**
 * Converts one uploaded GLB into an MJCF object that keeps its colours and textures. The result
 * lives under `data/imageto3D/<assetId>` like image-to-3D objects and is saved to the asset
 * library. Generated files are removed on failure.
 */
export async function runGlbToMjcf({
  file,
  name,
  category,
  signal,
}: {
  file: File;
  name?: string;
  category?: unknown;
  signal?: AbortSignal;
}): Promise<ObjectModelOutcome> {
  const assetId = randomUUID();
  const scratch = dataPath('glb-import', assetId);
  const directory = dataPath('imageto3D', assetId);
  try {
    await mkdir(scratch, { recursive: true });
    await mkdir(directory, { recursive: true });
    // The upload's own name is never used as a path.
    const glbPath = path.join(scratch, 'asset.glb');
    await writeFile(glbPath, new Uint8Array(await file.arrayBuffer()));

    const outcome = await convertGlbToObjectModel({
      glbPath,
      directory,
      bundleId: assetId,
      runner: resolvePythonRunner(integrationPath(), 'obj2mjcf'),
      source: 'GLB',
      name,
      fallbackName: file.name,
      category,
      tag: 'glb-import',
      signal,
    });
    return { assetId, ...outcome };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
