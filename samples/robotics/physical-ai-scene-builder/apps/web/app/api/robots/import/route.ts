// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { importRobot, RobotImportError } from '@/lib/process/robotImport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(message: string, status = 400): Response {
  return Response.json({ errors: [{ message }] }, { status });
}

/**
 * Converts an uploaded USD or MJCF robot and saves it as a robot of the given project. The browser
 * sends every file with its path inside the ZIP in `paths`, and optionally the robot file to use
 * as `entry`.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const form = await request.formData();
    const projectId = Number(form.get('projectId'));
    if (!Number.isInteger(projectId) || projectId < 1) return errorResponse('Choose a project.');

    const files = form.getAll('files').filter((entry): entry is File => entry instanceof File);
    let paths: unknown;
    try {
      paths = JSON.parse(String(form.get('paths') ?? '[]'));
    } catch {
      return errorResponse('The uploaded file list is invalid.');
    }
    if (!Array.isArray(paths) || paths.length !== files.length) {
      return errorResponse('Choose a ZIP that contains a USD or MJCF robot.');
    }
    const result = await importRobot({
      projectId,
      entries: files.map((file, index) => ({ path: paths[index], file })),
      name: String(form.get('name') ?? ''),
      entry: String(form.get('entry') ?? ''),
      signal: request.signal,
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof RobotImportError) return errorResponse(error.message, error.status);
    return errorResponse(
      error instanceof Error ? error.message : 'The robot could not be imported.',
      500,
    );
  }
}
