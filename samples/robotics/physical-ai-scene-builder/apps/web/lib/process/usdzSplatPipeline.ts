// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { dataPath } from '@mujoco-studio/payload/storage';

import { integrationPath } from '@/lib/process/integrationPaths';
import { Obj2MjcfError } from '@/lib/process/obj2mjcf';
import { resolvePythonRunner } from '@/lib/process/pythonWorkerProcess';
import { runOneShotProcess } from '@/lib/process/runOneShotProcess';
import type { UsdzSplatInfo } from '@/lib/scenes/usdzSplatApi';

export const MAX_USDZ_SPLAT_BYTES = 500 * 1024 * 1024;
const CONVERT_TIMEOUT_MS = 300_000;

function lastLine(text: string): string {
  return text.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? '';
}

/** `robotic_studio.usdz_splat` prints its conversion metadata as the last line of stdout. */
export function usdzSplatInfo(stdout: string): UsdzSplatInfo {
  const fallback: UsdzSplatInfo = { gaussians: 0, shDegree: 0, upAxisHint: null, warnings: [] };
  try {
    const info = JSON.parse(stdout.trim().split(/\r?\n/).at(-1) ?? '{}') as Record<string, unknown>;
    return {
      gaussians: typeof info.gaussians === 'number' ? info.gaussians : 0,
      shDegree: typeof info.shDegree === 'number' ? info.shDegree : 0,
      upAxisHint: typeof info.upAxisHint === 'string' ? info.upAxisHint : null,
      warnings: Array.isArray(info.warnings)
        ? info.warnings.filter((warning): warning is string => typeof warning === 'string')
        : [],
    };
  } catch {
    return fallback;
  }
}

/**
 * Converts a Gaussian-splat USDZ (Omniverse NuRec, as written by 3DGRUT) into a 3DGS PLY with
 * `robotic_studio.usdz_splat`. Nothing is kept on disk: the PLY is returned for the browser to
 * load like an uploaded scan.
 */
export async function runUsdzToSplat({
  file,
  signal,
}: {
  file: File;
  signal?: AbortSignal;
}): Promise<{ ply: Uint8Array; info: UsdzSplatInfo }> {
  const scratch = dataPath('usdz-splat', randomUUID());
  try {
    await mkdir(scratch, { recursive: true });
    // The upload's own name is never used as a path.
    const usdzPath = path.join(scratch, 'scan.usdz');
    const plyPath = path.join(scratch, 'scan.ply');
    await writeFile(usdzPath, new Uint8Array(await file.arrayBuffer()));
    const runner = resolvePythonRunner(integrationPath(), ['usd']);
    const result = await runOneShotProcess(
      runner.command,
      [...runner.args, '-m', 'robotic_studio.usdz_splat', usdzPath, plyPath],
      { cwd: integrationPath(), timeoutMs: CONVERT_TIMEOUT_MS, signal },
    );
    if (result.code !== 0) {
      throw new Obj2MjcfError(
        lastLine(result.stderr).replace(/^usdz-splat:\s*/, '') ||
          'This USDZ could not be converted to a splat.',
        422,
      );
    }
    return { ply: new Uint8Array(await readFile(plyPath)), info: usdzSplatInfo(result.stdout) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
