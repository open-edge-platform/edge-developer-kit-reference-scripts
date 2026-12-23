// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

/**
 * View-cube snapping in the viewport's three.js frame (Y-up; MuJoCo +Z maps to three.js +Y and
 * MuJoCo +Y to three.js -Z). OrbitControls orbits around +Y, so a camera exactly on the vertical
 * axis has no defined screen-up. Top and Bottom therefore sit a hair off the pole toward three.js
 * +Z, which gives a fixed convention that matches tilting over from the Front view:
 *
 * - Top: screen-up is three.js -Z (MuJoCo +Y).
 * - Bottom: screen-up is three.js +Z (MuJoCo -Y).
 * - Side faces, edges, and corners: screen-up is world up.
 */

export type Vec3 = readonly [number, number, number];

/** Polar offset from the vertical axis for Top/Bottom; above OrbitControls' own clamp (1e-6). */
export const VIEW_CUBE_POLE_OFFSET_RAD = 1e-3;

/** |cos| of the angle between the view axis and world up beyond which a drag starts within ~5° of a pole. */
export const POLE_DRAG_DOT_THRESHOLD = 0.996;

export function isNearPole(offsetFromTarget: Vec3): boolean {
  const length = Math.hypot(...offsetFromTarget);
  if (length < 1e-9) return false;
  return Math.abs(offsetFromTarget[1]) / length > POLE_DRAG_DOT_THRESHOLD;
}

function normalized([x, y, z]: Vec3): Vec3 {
  const length = Math.hypot(x, y, z);
  if (length < 1e-9) return [0, 0, 1];
  return [x / length, y / length, z / length];
}

/**
 * Camera position for a view-cube face, edge, or corner direction. The orbit target and the
 * camera's distance to it are kept, so snapping never moves the pivot.
 */
export function viewCubeSnapPosition(direction: Vec3, target: Vec3, distance: number): Vec3 {
  const [dx, dy, dz] = normalized(direction);
  let phi = Math.acos(Math.min(1, Math.max(-1, dy)));
  let theta = Math.atan2(dx, dz);
  if (phi < VIEW_CUBE_POLE_OFFSET_RAD) {
    phi = VIEW_CUBE_POLE_OFFSET_RAD;
    theta = 0;
  } else if (phi > Math.PI - VIEW_CUBE_POLE_OFFSET_RAD) {
    phi = Math.PI - VIEW_CUBE_POLE_OFFSET_RAD;
    theta = 0;
  }
  const radius = Math.max(distance, 1e-3);
  return [
    target[0] + radius * Math.sin(phi) * Math.sin(theta),
    target[1] + radius * Math.cos(phi),
    target[2] + radius * Math.sin(phi) * Math.cos(theta),
  ];
}

/** Direction clicked on the view cube: an edge or corner's centre, or the face normal. */
export function viewCubeClickDirection(objectPosition: Vec3, faceNormal: Vec3 | null): Vec3 {
  const [x, y, z] = objectPosition;
  if (x * x + y * y + z * z > 1e-9) return normalized(objectPosition);
  return normalized(faceNormal ?? [0, 0, 1]);
}
