// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Obj2MjcfError } from '@/lib/process/obj2mjcf';
import { MAX_USDZ_SPLAT_BYTES, runUsdzToSplat } from '@/lib/process/usdzSplatPipeline';
import { USDZ_SPLAT_INFO_HEADER } from '@/lib/scenes/usdzSplatApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(message: string, status = 400): Response {
  return Response.json({ errors: [{ message }] }, { status });
}

/** Converts an uploaded Gaussian-splat USDZ into a PLY; conversion details ride in a header. */
export async function POST(request: Request): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse('Upload the USDZ file as multipart form data.');
  }
  const file = form.get('file');
  if (!(file instanceof File) || !/\.usdz$/i.test(file.name)) {
    return errorResponse('Choose a .usdz file.');
  }
  if (!file.size || file.size > MAX_USDZ_SPLAT_BYTES) {
    return errorResponse(`Choose a USDZ file up to ${MAX_USDZ_SPLAT_BYTES / (1024 * 1024)} MB.`);
  }
  try {
    const { ply, info } = await runUsdzToSplat({ file, signal: request.signal });
    return new Response(ply as Uint8Array<ArrayBuffer>, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store',
        [USDZ_SPLAT_INFO_HEADER]: encodeURIComponent(JSON.stringify(info)),
      },
    });
  } catch (error) {
    if (error instanceof Obj2MjcfError) return errorResponse(error.message, error.status);
    return errorResponse(
      error instanceof Error ? error.message : 'The USDZ could not be converted.',
      500,
    );
  }
}
