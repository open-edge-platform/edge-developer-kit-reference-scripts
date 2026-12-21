// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

/**
 * Units real-robot joint readings come in. `so101-normalized` is LeRobot's default SO-101 calibration
 * (joints -100..100 across the joint range, gripper 0..100), the convention Evaluate uses;
 * `degrees` is LeRobot with `use_degrees` (the gripper stays 0..100).
 */
export const HOME_POSE_UNITS = ['so101-normalized', 'degrees', 'radians'] as const;
export type HomePoseUnit = (typeof HOME_POSE_UNITS)[number];

export interface HomePoseJoint {
  name: string;
  type: 'hinge' | 'slide';
  range: readonly [number, number];
  limited: boolean;
}

/**
 * How recorded joints map onto scene joints when their names differ, for example a bimanual
 * recording (`left_joint1.pos`) onto namespaced robot copies (`robot_2_3__joint1`).
 */
export interface JointMapping {
  /** Recorded name prefix to scene name prefix, such as `{ "left_": "robot_2_3__" }`. */
  prefixes?: Record<string, string>;
  /** Recorded name (with or without `.pos`) to the exact scene joint name. */
  joints?: Record<string, string>;
  /** Per recorded name: `value * scale + offset`, applied before the unit conversion. */
  transforms?: Record<string, { scale?: number; offset?: number }>;
}

export interface RecordedJoint {
  /** The recorded name as given. */
  key: string;
  joint: HomePoseJoint;
  /** Recorded value to scene units (radians or meters), unclamped. */
  toScene: (value: number) => number;
}

function isGripper(name: string) {
  const lower = name.toLowerCase();
  return lower === 'gripper' || lower.endsWith('__gripper');
}

/** A recorded name (`shoulder_pan.pos`) matches the scene joint or a namespaced copy of it. */
function matchJoint(joints: readonly HomePoseJoint[], key: string): HomePoseJoint {
  const bare = key.replace(/\.pos$/, '');
  const exact = joints.find((joint) => joint.name === bare);
  if (exact) return exact;
  const namespaced = joints.filter((joint) => joint.name.endsWith(`__${bare}`));
  if (namespaced.length === 1) return namespaced[0];
  if (namespaced.length > 1) {
    throw new Error(
      `'${key}' matches ${namespaced.map((joint) => joint.name).join(', ')}; use the full joint name.`,
    );
  }
  throw new Error(
    `'${key}' is not a joint in the scene. Scene joints: ${joints.map((joint) => joint.name).join(', ')}.`,
  );
}

function toSceneUnits(joint: HomePoseJoint, value: number, unit: HomePoseUnit): number {
  const [lower, upper] = joint.range;
  const normalized = unit === 'so101-normalized' || (unit === 'degrees' && isGripper(joint.name));
  if (normalized) {
    if (!joint.limited) {
      throw new Error(
        `Joint '${joint.name}' has no range, so a normalized value cannot be mapped.`,
      );
    }
    const low = isGripper(joint.name) ? 0 : -100;
    return lower + ((value - low) / (100 - low)) * (upper - lower);
  }
  if (unit === 'degrees' && joint.type === 'hinge') return (value * Math.PI) / 180;
  return value;
}

/** Finds the scene joint for a recorded name, through the mapping first, then by name. */
function mappedJoint(
  joints: readonly HomePoseJoint[],
  key: string,
  mapping: JointMapping | undefined,
): HomePoseJoint {
  const bare = key.replace(/\.pos$/, '');
  const explicit = mapping?.joints?.[key] ?? mapping?.joints?.[bare];
  if (explicit) {
    const joint = joints.find((candidate) => candidate.name === explicit);
    if (!joint) throw new Error(`Mapped joint '${explicit}' (for '${key}') is not in the scene.`);
    return joint;
  }
  const prefixes = mapping?.prefixes ?? {};
  const prefix = Object.keys(prefixes)
    .filter((candidate) => bare.startsWith(candidate))
    .sort((a, b) => b.length - a.length)[0];
  if (prefix !== undefined) {
    return matchJoint(joints, prefixes[prefix] + bare.slice(prefix.length));
  }
  return matchJoint(joints, bare);
}

/**
 * Resolves recorded joint names to scene joints and their unit conversion. With `skipUnmatched`,
 * names with no scene joint are returned in `unmatched` instead of failing.
 */
export function resolveRecordedJoints(
  joints: readonly HomePoseJoint[],
  keys: readonly string[],
  unit: HomePoseUnit,
  mapping?: JointMapping,
  skipUnmatched = false,
): { resolved: RecordedJoint[]; unmatched: string[] } {
  const resolved: RecordedJoint[] = [];
  const unmatched: string[] = [];
  const used = new Set<string>();
  for (const key of keys) {
    let joint: HomePoseJoint;
    try {
      joint = mappedJoint(joints, key, mapping);
    } catch (error) {
      if (!skipUnmatched) throw error;
      unmatched.push(key);
      continue;
    }
    if (used.has(joint.name)) throw new Error(`Joint '${joint.name}' is given twice.`);
    used.add(joint.name);
    const bare = key.replace(/\.pos$/, '');
    const transform = mapping?.transforms?.[key] ?? mapping?.transforms?.[bare];
    const scale = transform?.scale ?? 1;
    const offset = transform?.offset ?? 0;
    resolved.push({
      key,
      joint,
      toScene: (value) => toSceneUnits(joint, value * scale + offset, unit),
    });
  }
  return { resolved, unmatched };
}

/** Converts recorded joint values to scene joint positions (radians or meters), by scene joint name. */
export function homePoseFromRecording(
  joints: readonly HomePoseJoint[],
  values: Readonly<Record<string, number>>,
  unit: HomePoseUnit,
  mapping?: JointMapping,
): Record<string, number> {
  const entries = Object.entries(values);
  if (!entries.length) throw new Error('Give at least one joint position.');
  for (const [key, value] of entries) {
    if (!Number.isFinite(value)) throw new Error(`'${key}' must be a finite number.`);
  }
  const { resolved } = resolveRecordedJoints(
    joints,
    entries.map(([key]) => key),
    unit,
    mapping,
  );
  const positions: Record<string, number> = {};
  for (const [index, { key, joint, toScene }] of resolved.entries()) {
    const value = entries[index][1];
    let position = toScene(value);
    const [lower, upper] = joint.range;
    if (joint.limited) {
      // Readings at a hard stop round a hair past it.
      const slack = (upper - lower) * 1e-3;
      if (position < lower - slack || position > upper + slack) {
        throw new Error(
          `'${key}' = ${value} (${unit}) is outside the scene range of '${joint.name}' ` +
            `[${lower.toFixed(4)}, ${upper.toFixed(4)}] ${joint.type === 'hinge' ? 'rad' : 'm'}. ` +
            'Check the unit; LeRobot SO-101 recordings are so101-normalized unless recorded with use_degrees.',
        );
      }
      position = Math.min(upper, Math.max(lower, position));
    }
    positions[joint.name] = position;
  }
  return positions;
}
