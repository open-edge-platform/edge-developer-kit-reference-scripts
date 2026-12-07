// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Obj2MjcfError } from '@/lib/process/obj2mjcf';
import { MAX_USD_BYTES, runUsdToMjcf } from '@/lib/process/usdToMjcfPipeline';
import { USD_FILE } from '@/lib/scenes/obj2mjcfApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(message: string, status = 400): Response {
  return Response.json({ errors: [{ message }] }, { status });
}

/**
 * Converts one uploaded USD/USDZ file into an MJCF object with its colours and textures and saves
 * it to the asset library. The response has the shape of `/api/assets/obj2mjcf` plus `warnings`.
 */
export async function POST(request: Request): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse('Upload the USD file as multipart form data.');
  }
  const file = form.get('file');
  if (!(file instanceof File) || !USD_FILE.test(file.name)) {
    return errorResponse('Choose a USD, USDA, USDC, or USDZ file.');
  }
  if (file.size > MAX_USD_BYTES) return errorResponse('Choose a file smaller than 200 MB.');

  const name = form.get('name');
  try {
    const result = await runUsdToMjcf({
      file,
      name: typeof name === 'string' ? name : undefined,
      category: form.get('category'),
      signal: request.signal,
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof Obj2MjcfError) return errorResponse(error.message, error.status);
    return errorResponse(
      error instanceof Error ? error.message : 'The USD asset could not be converted.',
      500,
    );
  }
}
