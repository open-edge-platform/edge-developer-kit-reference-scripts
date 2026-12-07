// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { dataPath } from '@mujoco-studio/payload/storage';

import {
  convertGlbToObjectModel,
  lastLine,
  STEP_TIMEOUT_MS,
  type ObjectModelOutcome,
} from '@/lib/process/glbToMjcfPipeline';
import { integrationPath } from '@/lib/process/integrationPaths';
import { Obj2MjcfError } from '@/lib/process/obj2mjcf';
import { resolvePythonRunner } from '@/lib/process/pythonWorkerProcess';
import { runOneShotProcess } from '@/lib/process/runOneShotProcess';

export const MAX_USD_BYTES = 200 * 1024 * 1024;

export interface UsdToMjcfOutcome extends ObjectModelOutcome {
  warnings: string[];
}

/** `robotic_studio.usd_import` prints its conversion metadata as the last line of stdout. */
function converterWarnings(stdout: string): string[] {
  try {
    const info = JSON.parse(stdout.trim().split(/\r?\n/).at(-1) ?? '{}') as { warnings?: unknown };
    return Array.isArray(info.warnings)
      ? info.warnings.filter((warning): warning is string => typeof warning === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Converts one uploaded USD/USDA/USDC/USDZ file into an MJCF object that keeps its colours and
 * textures: `robotic_studio.usd_import` (USD to a Y-up, metre-scaled GLB), `services/glb2obj`
 * (GLB to OBJ + MTL + textures), then `obj2mjcf`. The result lives under `data/imageto3D/<assetId>`
 * like image-to-3D objects and is saved to the asset library. Both Python steps run in the
 * `integrations/python` environment (extras `usd` and `obj2mjcf`), not in the glb2obj project.
 * Generated files are removed on failure.
 */
export async function runUsdToMjcf({
  file,
  name,
  category,
  signal,
}: {
  file: File;
  name?: string;
  category?: unknown;
  signal?: AbortSignal;
}): Promise<UsdToMjcfOutcome> {
  const assetId = randomUUID();
  const scratch = dataPath('usd-import', assetId);
  const directory = dataPath('imageto3D', assetId);
  try {
    await mkdir(scratch, { recursive: true });
    await mkdir(directory, { recursive: true });
    // The upload's own name is never used as a path: only its extension selects the USD format.
    const usdPath = path.join(scratch, `asset${path.extname(file.name).toLowerCase()}`);
    const glbPath = path.join(scratch, 'asset.glb');
    await writeFile(usdPath, new Uint8Array(await file.arrayBuffer()));

    const runner = resolvePythonRunner(integrationPath(), ['usd', 'obj2mjcf']);
    const usd = await runOneShotProcess(
      runner.command,
      [...runner.args, '-m', 'robotic_studio.usd_import', usdPath, glbPath],
      { cwd: integrationPath(), timeoutMs: STEP_TIMEOUT_MS, signal },
    );
    if (usd.code !== 0) {
      throw new Obj2MjcfError(
        `This USD asset could not be converted: ${lastLine(usd.stderr)}`,
        422,
      );
    }

    const outcome = await convertGlbToObjectModel({
      glbPath,
      directory,
      bundleId: assetId,
      runner,
      source: 'USD asset',
      name,
      fallbackName: file.name,
      category,
      tag: 'usd-import',
      signal,
    });
    return { assetId, ...outcome, warnings: converterWarnings(usd.stdout) };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
