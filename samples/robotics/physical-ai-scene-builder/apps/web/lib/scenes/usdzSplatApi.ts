// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export const USDZ_SPLAT_INFO_HEADER = 'X-Splat-Conversion';

export interface UsdzSplatInfo {
  gaussians: number;
  shDegree: number;
  /** Scan axis the USD transform points up (for example `-y`), when it is axis-aligned. */
  upAxisHint: string | null;
  warnings: string[];
}

export function isUsdzFile(file: { name: string }): boolean {
  return /\.usdz$/i.test(file.name);
}

/** Converts a Gaussian-splat USDZ on the server and returns the PLY as a file to load. */
export async function convertUsdzSplat(file: File): Promise<{ file: File; info: UsdzSplatInfo }> {
  const form = new FormData();
  form.append('file', file);
  const response = await fetch('/api/assets/usdz-to-splat', { method: 'POST', body: form });
  if (!response.ok) {
    let message = 'The USDZ could not be converted to a splat.';
    try {
      const body = (await response.json()) as { errors?: { message?: string }[] };
      message = body.errors?.[0]?.message ?? message;
    } catch {
      // Keep the generic message.
    }
    throw new Error(message);
  }
  let info: UsdzSplatInfo = { gaussians: 0, shDegree: 0, upAxisHint: null, warnings: [] };
  try {
    info = JSON.parse(
      decodeURIComponent(response.headers.get(USDZ_SPLAT_INFO_HEADER) ?? ''),
    ) as UsdzSplatInfo;
  } catch {
    // Details are optional; the PLY is what matters.
  }
  const bytes = await response.arrayBuffer();
  const name = file.name.replace(/\.usdz$/i, '.ply');
  return { file: new File([bytes], name, { type: 'application/octet-stream' }), info };
}
