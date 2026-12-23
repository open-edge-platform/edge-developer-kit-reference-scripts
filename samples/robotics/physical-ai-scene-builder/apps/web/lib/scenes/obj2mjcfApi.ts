// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export interface Obj2MjcfConversion {
  assetId: string;
  mjcf: string;
  files: string[];
}

export interface Obj2MjcfUploadResult extends Obj2MjcfConversion {
  /** Why the converted object could not be saved to the asset library, if it wasn't. */
  libraryError: string | null;
}

export interface UsdToMjcfResult extends Obj2MjcfUploadResult {
  /** Non-fatal converter notices, such as textures that could not be read. */
  warnings: string[];
}

interface Obj2MjcfErrorResponse {
  errors?: { message?: string }[];
}

export const USD_FILE = /\.(usd|usda|usdc|usdz)$/i;
export const GLB_FILE = /\.glb$/i;

async function postConversion(
  kind: 'obj' | 'usd' | 'glb',
  body: FormData,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<UsdToMjcfResult> {
  const endpoint =
    kind === 'usd'
      ? '/api/assets/usd-to-mjcf'
      : kind === 'glb'
        ? '/api/assets/glb-to-mjcf'
        : '/api/assets/obj2mjcf';
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(endpoint, { method: 'POST', body, signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error(timeoutMessage);
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }

  const result = (await response.json()) as Partial<UsdToMjcfResult> & Obj2MjcfErrorResponse;
  if (!response.ok) {
    throw new Error(result.errors?.[0]?.message ?? 'The object could not be converted.');
  }
  if (!result.assetId || !result.mjcf || !result.files) {
    throw new Error('The converted object was not returned. Try again.');
  }
  return {
    assetId: result.assetId,
    mjcf: result.mjcf,
    files: result.files,
    libraryError: result.libraryError ?? null,
    warnings: result.warnings ?? [],
  };
}

/** Uploads an OBJ + MTL + textures and runs `obj2mjcf` to get back an MJCF body and its assets. */
export async function convertObjToMjcf({
  obj,
  mtl,
  textures,
  name,
  category,
}: {
  obj: File;
  mtl: File;
  textures: readonly File[];
  /** Asset-library name; the OBJ filename is used when empty. */
  name?: string;
  category?: string;
}): Promise<Obj2MjcfUploadResult> {
  const body = new FormData();
  body.append('obj', obj);
  body.append('mtl', mtl);
  for (const texture of textures) body.append('textures', texture);
  const trimmedName = name?.trim();
  if (trimmedName) body.append('name', trimmedName);
  if (category) body.append('category', category);

  // obj2mjcf can take a while on large meshes (convex decomposition is optional and unused here).
  const { assetId, mjcf, files, libraryError } = await postConversion(
    'obj',
    body,
    120_000,
    'Converting this object is taking too long. Try again.',
  );
  return { assetId, mjcf, files, libraryError };
}

/**
 * Uploads one USD, USDA, USDC, or USDZ file. The server converts it to a GLB, then to OBJ + MTL +
 * textures, then runs `obj2mjcf`, so base colours and textures survive into the MJCF.
 */
export function convertUsdToMjcf({
  file,
  name,
  category,
}: {
  file: File;
  /** Asset-library name; the USD filename is used when empty. */
  name?: string;
  category?: string;
}): Promise<UsdToMjcfResult> {
  const body = new FormData();
  body.append('file', file);
  const trimmedName = name?.trim();
  if (trimmedName) body.append('name', trimmedName);
  if (category) body.append('category', category);
  return postConversion(
    'usd',
    body,
    300_000,
    'Converting this USD asset is taking too long. Try again.',
  );
}

/**
 * Uploads one GLB. The server converts it to OBJ + MTL + textures, then runs `obj2mjcf`, so base
 * colours and textures survive into the MJCF.
 */
export async function convertGlbToMjcf({
  file,
  name,
  category,
}: {
  file: File;
  /** Asset-library name; the GLB filename is used when empty. */
  name?: string;
  category?: string;
}): Promise<Obj2MjcfUploadResult> {
  const body = new FormData();
  body.append('file', file);
  const trimmedName = name?.trim();
  if (trimmedName) body.append('name', trimmedName);
  if (category) body.append('category', category);
  const { assetId, mjcf, files, libraryError } = await postConversion(
    'glb',
    body,
    300_000,
    'Converting this GLB is taking too long. Try again.',
  );
  return { assetId, mjcf, files, libraryError };
}

export function obj2mjcfFileUrl(assetId: string, filename: string): string {
  return `/api/assets/obj2mjcf/${encodeURIComponent(assetId)}/file/${encodeURIComponent(filename)}`;
}
