// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { Simulation } from '@mujoco-studio/mujoco';

import { inventory } from './sceneCheck';

/**
 * `simulate` and `replay_dataset`: run the live browser model forward in time, optionally driving
 * robot joints along a path, and report what happened: object motion, contacts, joint tracking,
 * and task success predicates. The editor restores the start state afterwards unless asked not to.
 */

type Vec3 = [number, number, number];

/** A joint path in scene units: `positions[frame][column]` at `times[frame]` seconds. */
export interface JointPath {
  jointIndices: number[];
  times: number[];
  positions: number[][];
}

export type DriveMode = 'auto' | 'actuators' | 'kinematic';

export type SuccessPredicate =
  | { type: 'contact'; a: string; b: string }
  | { type: 'no_contact'; a: string; b: string }
  | { type: 'distance'; a: string; b: string; max?: number; min?: number }
  | { type: 'inside'; a: string; b: string; margin?: number }
  | { type: 'lifted'; a: string; height: number }
  | {
      type: 'aligned';
      a: string;
      b: string;
      axisA?: 'x' | 'y' | 'z';
      axisB?: 'x' | 'y' | 'z';
      toleranceDegrees?: number;
    };

export interface RolloutOptions {
  seconds: number;
  path?: JointPath;
  /** Recorded joint states over time (same joints as `path`), to measure how far the sim drifts. */
  reference?: JointPath;
  drive?: DriveMode;
  /** Bodies or sites whose positions are sampled over time; free objects are always reported. */
  track?: string[];
  sampleEvery?: number;
  success?: SuccessPredicate[];
  /** Times (seconds) at which to keep the full state, for rendering frames afterwards. */
  snapshotTimes?: number[];
}

export interface PredicateResult {
  predicate: SuccessPredicate;
  ok: boolean;
  /** The measured quantity: distance (m), height gain (m), angle (degrees), or contact (0/1). */
  value: number;
  /** First sampled time this predicate held, or null. */
  firstHeldAt: number | null;
}

export interface RolloutResult {
  seconds: number;
  steps: number;
  timestep: number;
  stable: boolean;
  /** How each driven joint followed the path. */
  drive: { joint: string; via: string }[];
  objects: { name: string; start: Vec3; end: Vec3; quat: number[]; moved: number; drop: number }[];
  samples: { time: number; positions: Record<string, Vec3> }[];
  contacts: { a: string; b: string; start: number; end: number | null }[];
  contactsTruncated: boolean;
  /** Per driven joint: how far the simulated joint stayed from the commanded path (and reference). */
  tracking: {
    joint: string;
    rmsError: number;
    maxError: number;
    referenceRmsError?: number;
    referenceMaxError?: number;
  }[];
  success: {
    ok: boolean;
    predicates: PredicateResult[];
    /** First sampled time all predicates held together, or null. */
    achievedAt: number | null;
  } | null;
  finalJoints: Record<string, number>;
}

export const MAX_ROLLOUT_SECONDS = 60;
const MAX_SAMPLES = 300;
const MAX_CONTACT_EVENTS = 200;
/** Contacts and predicates are checked this often, not every physics step. */
const CHECK_INTERVAL = 0.01;
const HINGE = 3;
const SLIDE = 2;
const TRANSMISSION_JOINT = 0;
const BIAS_AFFINE = 1;

const STATE_FIELDS = [
  'qpos',
  'qvel',
  'act',
  'ctrl',
  'qacc_warmstart',
  'qfrc_applied',
  'xfrc_applied',
  'mocap_pos',
  'mocap_quat',
] as const;

export interface SavedState {
  fields: (readonly [string, Float64Array])[];
  time: number;
}

/** Copies the live state so it can be put back after a rollout or frame renders. */
export function captureState(simulation: Simulation): SavedState {
  const data = simulation.data as unknown as Record<string, Float64Array> & { time: number };
  return {
    fields: STATE_FIELDS.flatMap((field) =>
      data[field] && data[field].length ? [[field, Float64Array.from(data[field])] as const] : [],
    ),
    time: data.time,
  };
}

export function restoreState(simulation: Simulation, saved: SavedState): void {
  const data = simulation.data as unknown as Record<string, Float64Array> & { time: number };
  for (const [field, values] of saved.fields) data[field].set(values);
  data.time = saved.time;
  simulation.forward();
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function roundVec(values: ArrayLike<number>): Vec3 {
  return [round(values[0]), round(values[1]), round(values[2])];
}

interface Frame {
  position: () => Vec3;
  /** Row-major 3x3 world rotation. */
  rotation: () => ArrayLike<number>;
  body: number;
}

function namedFrame(simulation: Simulation, name: string): Frame {
  const model = simulation.model;
  const bodyNames = model.name_bodyadr as Int32Array;
  for (let body = 0; body < model.nbody; body++) {
    if (simulation.nameAt(bodyNames[body]) === name) {
      return {
        body,
        position: () => {
          const p = simulation.bodyPositions;
          return [p[body * 3], p[body * 3 + 1], p[body * 3 + 2]];
        },
        rotation: () => simulation.bodyRotations.subarray(body * 9, body * 9 + 9),
      };
    }
  }
  const siteNames = model.name_siteadr as Int32Array;
  const siteBody = model.site_bodyid as Int32Array;
  for (let site = 0; site < model.nsite; site++) {
    if (simulation.nameAt(siteNames[site]) === name) {
      return {
        body: siteBody[site],
        position: () => {
          const p = simulation.data.site_xpos as Float64Array;
          return [p[site * 3], p[site * 3 + 1], p[site * 3 + 2]];
        },
        rotation: () =>
          (simulation.data.site_xmat as Float64Array).subarray(site * 9, site * 9 + 9),
      };
    }
  }
  throw new Error(`'${name}' is not a body or site in the scene. Read get_scene for names.`);
}

/** Every body in the subtree rooted at `root` (including it). */
function subtree(simulation: Simulation, root: number): Set<number> {
  const parent = simulation.model.body_parentid as Int32Array;
  const bodies = new Set([root]);
  for (let body = root + 1; body < simulation.model.nbody; body++) {
    if (bodies.has(parent[body])) bodies.add(body);
  }
  return bodies;
}

/** World axis-aligned bounds of the colliding geoms in a subtree. */
function worldBounds(
  simulation: Simulation,
  bodies: Set<number>,
): { low: Vec3; high: Vec3 } | null {
  const model = simulation.model;
  const geomBody = model.geom_bodyid as Int32Array;
  const contype = model.geom_contype as Int32Array;
  const conaffinity = model.geom_conaffinity as Int32Array;
  const aabb = model.geom_aabb as Float64Array;
  const positions = simulation.geomPositions;
  const rotations = simulation.geomRotations;
  let low: Vec3 | null = null;
  let high: Vec3 | null = null;
  for (let geom = 0; geom < model.ngeom; geom++) {
    if (!bodies.has(geomBody[geom]) || (contype[geom] === 0 && conaffinity[geom] === 0)) continue;
    const r = rotations.subarray(geom * 9, geom * 9 + 9);
    const local = aabb.subarray(geom * 6, geom * 6 + 6);
    for (let axis = 0; axis < 3; axis++) {
      const center =
        positions[geom * 3 + axis] +
        r[axis * 3] * local[0] +
        r[axis * 3 + 1] * local[1] +
        r[axis * 3 + 2] * local[2];
      const half =
        Math.abs(r[axis * 3]) * local[3] +
        Math.abs(r[axis * 3 + 1]) * local[4] +
        Math.abs(r[axis * 3 + 2]) * local[5];
      if (!low || !high) {
        low = [Infinity, Infinity, Infinity];
        high = [-Infinity, -Infinity, -Infinity];
      }
      low[axis] = Math.min(low[axis], center - half);
      high[axis] = Math.max(high[axis], center + half);
    }
  }
  return low && high ? { low, high } : null;
}

const AXIS_COLUMN = { x: 0, y: 1, z: 2 } as const;

function axisOf(rotation: ArrayLike<number>, axis: 'x' | 'y' | 'z'): Vec3 {
  const column = AXIS_COLUMN[axis];
  return [rotation[column], rotation[3 + column], rotation[6 + column]];
}

/** Which body pairs touch right now, as `a\0b` keys of geom body names (sorted). */
function touchingPairs(
  simulation: Simulation,
  interesting: Set<number>,
): Map<string, [string, string]> {
  const model = simulation.model;
  const data = simulation.data;
  const geomBody = model.geom_bodyid as Int32Array;
  const rootOf = model.body_rootid as Int32Array;
  const bodyNames = model.name_bodyadr as Int32Array;
  const name = (body: number) =>
    body === 0 ? 'world' : simulation.nameAt(bodyNames[body]) || `body ${body}`;
  const pairs = new Map<string, [string, string]>();
  for (let index = 0; index < data.ncon; index++) {
    const contact = data.contact.get(index);
    if (!contact) continue;
    const bodies = [geomBody[contact.geom1], geomBody[contact.geom2]];
    (contact as { delete?: () => void }).delete?.();
    if (!interesting.has(rootOf[bodies[0]]) && !interesting.has(rootOf[bodies[1]])) continue;
    const names = [name(bodies[0]), name(bodies[1])].sort() as [string, string];
    pairs.set(`${names[0]}\u0000${names[1]}`, names);
  }
  return pairs;
}

function inContact(simulation: Simulation, a: Set<number>, b: Set<number>): boolean {
  const geomBody = simulation.model.geom_bodyid as Int32Array;
  const data = simulation.data;
  for (let index = 0; index < data.ncon; index++) {
    const contact = data.contact.get(index);
    if (!contact) continue;
    const first = geomBody[contact.geom1];
    const second = geomBody[contact.geom2];
    (contact as { delete?: () => void }).delete?.();
    if ((a.has(first) && b.has(second)) || (a.has(second) && b.has(first))) return true;
  }
  return false;
}

interface CompiledPredicate {
  predicate: SuccessPredicate;
  evaluate: () => { ok: boolean; value: number };
  firstHeldAt: number | null;
}

function compilePredicate(simulation: Simulation, predicate: SuccessPredicate): CompiledPredicate {
  const a = namedFrame(simulation, predicate.a);
  const compiled = (evaluate: CompiledPredicate['evaluate']): CompiledPredicate => ({
    predicate,
    evaluate,
    firstHeldAt: null,
  });
  switch (predicate.type) {
    case 'lifted': {
      const startZ = a.position()[2];
      return compiled(() => {
        const gain = a.position()[2] - startZ;
        return { ok: gain >= predicate.height, value: gain };
      });
    }
    case 'contact':
    case 'no_contact': {
      const b = namedFrame(simulation, predicate.b);
      const bodiesA = subtree(simulation, a.body);
      const bodiesB = subtree(simulation, b.body);
      return compiled(() => {
        const touching = inContact(simulation, bodiesA, bodiesB);
        return { ok: predicate.type === 'contact' ? touching : !touching, value: touching ? 1 : 0 };
      });
    }
    case 'distance': {
      const b = namedFrame(simulation, predicate.b);
      return compiled(() => {
        const p = a.position();
        const q = b.position();
        const gap = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        return {
          ok: gap <= (predicate.max ?? Infinity) && gap >= (predicate.min ?? 0),
          value: gap,
        };
      });
    }
    case 'inside': {
      const b = namedFrame(simulation, predicate.b);
      const bodiesB = subtree(simulation, b.body);
      const margin = predicate.margin ?? 0;
      return compiled(() => {
        const bounds = worldBounds(simulation, bodiesB);
        const p = a.position();
        if (!bounds) return { ok: false, value: Infinity };
        // Signed distance to the nearest face: positive inside.
        const depth = Math.min(
          ...[0, 1, 2].flatMap((axis) => [p[axis] - bounds.low[axis], bounds.high[axis] - p[axis]]),
        );
        return { ok: depth >= margin, value: depth };
      });
    }
    case 'aligned': {
      const b = namedFrame(simulation, predicate.b);
      const tolerance = predicate.toleranceDegrees ?? 10;
      return compiled(() => {
        const u = axisOf(a.rotation(), predicate.axisA ?? 'z');
        const v = axisOf(b.rotation(), predicate.axisB ?? 'z');
        const cosine = Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]);
        const angle = (Math.acos(Math.min(1, cosine)) * 180) / Math.PI;
        return { ok: angle <= tolerance, value: angle };
      });
    }
  }
}

interface DrivenJoint {
  joint: number;
  column: number;
  qpos: number;
  dof: number;
  /** Position-servo actuator and its gear, or null to set the joint directly. */
  actuator: { index: number; gear: number; range: [number, number] | null } | null;
  name: string;
}

function positionActuators(simulation: Simulation): Map<number, DrivenJoint['actuator']> {
  const model = simulation.model;
  const trnType = model.actuator_trntype as Int32Array;
  const trnId = model.actuator_trnid as Int32Array;
  const biasType = model.actuator_biastype as Int32Array;
  const biasPrm = model.actuator_biasprm as Float64Array;
  const gear = model.actuator_gear as Float64Array;
  const ctrlRange = model.actuator_ctrlrange as Float64Array;
  const byJoint = new Map<number, DrivenJoint['actuator']>();
  for (let actuator = 0; actuator < model.nu; actuator++) {
    // A position servo pulls toward ctrl: affine bias with a -kp term on the joint position.
    if (trnType[actuator] !== TRANSMISSION_JOINT || biasType[actuator] !== BIAS_AFFINE) continue;
    if (biasPrm[actuator * 10 + 1] === 0) continue;
    const low = ctrlRange[actuator * 2];
    const high = ctrlRange[actuator * 2 + 1];
    byJoint.set(trnId[actuator * 2], {
      index: actuator,
      gear: gear[actuator * 6] || 1,
      range: low < high ? [low, high] : null,
    });
  }
  return byJoint;
}

function interpolate(path: JointPath, time: number, column: number): number {
  const { times, positions } = path;
  if (time <= times[0]) return positions[0][column];
  const last = times.length - 1;
  if (time >= times[last]) return positions[last][column];
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) low = middle;
    else high = middle;
  }
  const span = times[high] - times[low];
  const t = span > 0 ? (time - times[low]) / span : 0;
  return positions[low][column] + (positions[high][column] - positions[low][column]) * t;
}

/** Validates a joint path: increasing times and one finite value per joint per frame. */
export function checkPath(path: JointPath): void {
  if (!path.times.length) throw new Error('The joint path has no waypoints.');
  if (path.times.length !== path.positions.length) {
    throw new Error('Give one row of positions per waypoint time.');
  }
  for (let index = 0; index < path.times.length; index++) {
    if (
      !Number.isFinite(path.times[index]) ||
      (index && path.times[index] < path.times[index - 1])
    ) {
      throw new Error('Waypoint times must be finite and increasing.');
    }
    const row = path.positions[index];
    if (row.length !== path.jointIndices.length || !row.every(Number.isFinite)) {
      throw new Error(`Waypoint ${index} needs ${path.jointIndices.length} finite joint values.`);
    }
  }
}

/**
 * Runs the live model for `seconds`, starting from its current state. Leaves the final state in
 * place; callers restore it (captureState/restoreState) unless the agent wants to keep it.
 */
export function runRollout(
  simulation: Simulation,
  options: RolloutOptions,
): { result: RolloutResult; snapshots: SavedState[] } {
  const model = simulation.model;
  const data = simulation.data;
  const seconds = Math.min(MAX_ROLLOUT_SECONDS, Math.max(simulation.timestep, options.seconds));
  const steps = Math.max(1, Math.round(seconds / simulation.timestep));
  const drive = options.drive ?? 'auto';
  const found = inventory(simulation);
  const jointNames = model.name_jntadr as Int32Array;
  const jointType = model.jnt_type as Int32Array;
  const qposAddress = model.jnt_qposadr as Int32Array;
  const dofAddress = model.jnt_dofadr as Int32Array;
  const actuatorNames = model.name_actuatoradr as Int32Array;
  const qpos = data.qpos as Float64Array;
  const qvel = data.qvel as Float64Array;
  const ctrl = data.ctrl as Float64Array;
  const jointName = (joint: number) => simulation.nameAt(jointNames[joint]) || `joint ${joint}`;

  if (options.path) checkPath(options.path);
  if (options.reference) {
    checkPath(options.reference);
    if (options.reference.jointIndices.join() !== options.path?.jointIndices.join()) {
      throw new Error('The reference must list the same joints as the path.');
    }
  }
  const servos = positionActuators(simulation);
  const driven: DrivenJoint[] = (options.path?.jointIndices ?? []).map((joint, column) => {
    if (jointType[joint] !== HINGE && jointType[joint] !== SLIDE) {
      throw new Error(`Joint '${jointName(joint)}' is not a hinge or slide joint.`);
    }
    const servo = drive === 'kinematic' ? null : (servos.get(joint) ?? null);
    if (drive === 'actuators' && !servo) {
      throw new Error(
        `Joint '${jointName(joint)}' has no position actuator; use drive 'auto' or 'kinematic'.`,
      );
    }
    return {
      joint,
      column,
      qpos: qposAddress[joint],
      dof: dofAddress[joint],
      actuator: servo,
      name: jointName(joint),
    };
  });

  const objects = found.objects.map((body) => ({
    body,
    name: found.bodyName(body),
    start: roundVec(simulation.bodyPositions.subarray(body * 3, body * 3 + 3)),
  }));
  const tracked = [
    ...new Set([...(options.track ?? []), ...objects.map((object) => object.name)]),
  ].map((name) => ({ name, frame: namedFrame(simulation, name) }));
  const predicates = (options.success ?? []).map((predicate) =>
    compilePredicate(simulation, predicate),
  );
  const interesting = new Set(found.objects);
  const rootOf = model.body_rootid as Int32Array;
  for (const predicate of options.success ?? []) {
    interesting.add(rootOf[namedFrame(simulation, predicate.a).body]);
    if ('b' in predicate) interesting.add(rootOf[namedFrame(simulation, predicate.b).body]);
  }

  const sampleEvery = Math.max(
    options.sampleEvery ?? 0.1,
    seconds / MAX_SAMPLES,
    simulation.timestep,
  );
  const checkEvery = Math.max(1, Math.round(CHECK_INTERVAL / simulation.timestep));
  const sampleSteps = Math.max(1, Math.round(sampleEvery / simulation.timestep));
  const snapshotSteps = (options.snapshotTimes ?? []).map((time) =>
    Math.min(steps, Math.max(0, Math.round(time / simulation.timestep))),
  );
  const snapshots: SavedState[] = [];
  const samples: RolloutResult['samples'] = [];
  const open = new Map<string, number>();
  const contacts: RolloutResult['contacts'] = [];
  let contactsTruncated = false;
  const errors = driven.map(() => ({ sum: 0, max: 0, count: 0, referenceSum: 0, referenceMax: 0 }));
  let achievedAt: number | null = null;
  let stable = true;
  const startTime = data.time;

  const sample = (step: number) => {
    const positions: Record<string, Vec3> = {};
    for (const { name, frame } of tracked) positions[name] = roundVec(frame.position());
    samples.push({ time: round(step * simulation.timestep, 3), positions });
  };
  const check = (step: number) => {
    const time = round(step * simulation.timestep, 3);
    const now = touchingPairs(simulation, interesting);
    for (const [key, [a, b]] of now) {
      if (open.has(key)) continue;
      if (contacts.length >= MAX_CONTACT_EVENTS) {
        contactsTruncated = true;
        continue;
      }
      open.set(key, contacts.length);
      contacts.push({ a, b, start: time, end: null });
    }
    for (const [key, index] of open) {
      if (now.has(key)) continue;
      contacts[index].end = time;
      open.delete(key);
    }
    if (predicates.length) {
      let all = true;
      for (const predicate of predicates) {
        const { ok } = predicate.evaluate();
        if (ok && predicate.firstHeldAt === null) predicate.firstHeldAt = time;
        all &&= ok;
      }
      if (all && achievedAt === null) achievedAt = time;
    }
  };

  const apply = (time: number) => {
    for (const joint of driven) {
      const target = interpolate(options.path!, time, joint.column);
      if (joint.actuator) {
        const { index, gear, range } = joint.actuator;
        const value = target * gear;
        ctrl[index] = range ? Math.min(range[1], Math.max(range[0], value)) : value;
      } else {
        qpos[joint.qpos] = target;
        qvel[joint.dof] = 0;
      }
    }
  };

  if (driven.length) apply(0);
  simulation.forward();
  check(0);
  sample(0);
  if (snapshotSteps.includes(0)) snapshots.push(captureState(simulation));
  let step = 0;
  while (step < steps) {
    const time = (step + 1) * simulation.timestep;
    if (driven.length) apply(time);
    simulation.step(1);
    step += 1;
    // MuJoCo silently resets the state when the solver diverges; time no longer matches the step count.
    if (Math.abs(data.time - startTime - step * simulation.timestep) > simulation.timestep / 2) {
      stable = false;
      break;
    }
    if (driven.length) {
      // Kinematic joints are pinned to the path; re-apply after the step so they do not drift.
      for (const joint of driven) {
        if (!joint.actuator) {
          qpos[joint.qpos] = interpolate(options.path!, time, joint.column);
          qvel[joint.dof] = 0;
        }
      }
      for (const [index, joint] of driven.entries()) {
        const error = Math.abs(qpos[joint.qpos] - interpolate(options.path!, time, joint.column));
        errors[index].sum += error * error;
        errors[index].max = Math.max(errors[index].max, error);
        errors[index].count += 1;
        if (options.reference) {
          const drift = Math.abs(
            qpos[joint.qpos] - interpolate(options.reference, time, joint.column),
          );
          errors[index].referenceSum += drift * drift;
          errors[index].referenceMax = Math.max(errors[index].referenceMax, drift);
        }
      }
    }
    if (step % checkEvery === 0 || step === steps) {
      if (!qpos.every(Number.isFinite)) {
        stable = false;
        break;
      }
      if (driven.some((joint) => !joint.actuator)) simulation.forward();
      check(step);
    }
    if (step % sampleSteps === 0 || step === steps) sample(step);
    for (const target of snapshotSteps) {
      if (target === step) snapshots.push(captureState(simulation));
    }
  }
  simulation.forward();

  const predicateResults = predicates.map((predicate) => {
    const { ok, value } = predicate.evaluate();
    return {
      predicate: predicate.predicate,
      ok,
      value: round(value),
      firstHeldAt: predicate.firstHeldAt,
    };
  });
  const finalJoints: Record<string, number> = {};
  for (let joint = 0; joint < model.njnt; joint++) {
    if (jointType[joint] !== HINGE && jointType[joint] !== SLIDE) continue;
    finalJoints[jointName(joint)] = round(qpos[qposAddress[joint]]);
  }
  const result: RolloutResult = {
    seconds: round(data.time - startTime, 3),
    steps: step,
    timestep: simulation.timestep,
    stable,
    drive: driven.map((joint) => ({
      joint: joint.name,
      via: joint.actuator
        ? `actuator ${simulation.nameAt(actuatorNames[joint.actuator.index]) || joint.actuator.index}`
        : 'kinematic (joint set directly)',
    })),
    objects: objects.map(({ body, name, start }) => {
      const end = roundVec(simulation.bodyPositions.subarray(body * 3, body * 3 + 3));
      const quat = Array.from((data.xquat as Float64Array).subarray(body * 4, body * 4 + 4), (v) =>
        round(v),
      );
      return {
        name,
        start,
        end,
        quat,
        moved: round(Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2])),
        drop: round(start[2] - end[2]),
      };
    }),
    samples,
    contacts,
    contactsTruncated,
    tracking: driven.map((joint, index) => ({
      joint: joint.name,
      rmsError: round(Math.sqrt(errors[index].sum / Math.max(1, errors[index].count)), 5),
      maxError: round(errors[index].max, 5),
      ...(options.reference
        ? {
            referenceRmsError: round(
              Math.sqrt(errors[index].referenceSum / Math.max(1, errors[index].count)),
              5,
            ),
            referenceMaxError: round(errors[index].referenceMax, 5),
          }
        : {}),
    })),
    success: predicates.length
      ? {
          ok: predicateResults.every((predicate) => predicate.ok),
          predicates: predicateResults,
          achievedAt,
        }
      : null,
    finalJoints,
  };
  return { result, snapshots };
}
