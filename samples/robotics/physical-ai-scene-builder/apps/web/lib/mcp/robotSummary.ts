// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { RobotSummary } from '@/lib/scenes/api';

export type McpRobotFormat = 'built-in' | 'usd' | 'mjcf' | 'imported';

/** The compact list_robots view of a catalog robot; imports carry their format and base type. */
export function mcpRobotSummary(robot: RobotSummary) {
  const imported = robot.projectId !== null;
  const format: McpRobotFormat = !imported
    ? 'built-in'
    : robot.tags.includes('usd')
      ? 'usd'
      : robot.tags.includes('mjcf')
        ? 'mjcf'
        : 'imported';
  const floating = robot.tags.includes('floating-base');
  return {
    id: robot.id,
    name: robot.name,
    description: robot.description,
    manufacturer: robot.manufacturer,
    format,
    imported,
    tags: robot.tags,
    ...(imported ? { base: floating ? 'floating' : 'fixed' } : {}),
  };
}
