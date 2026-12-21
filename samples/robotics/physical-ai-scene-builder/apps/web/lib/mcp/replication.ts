// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { dataPath } from '@mujoco-studio/payload/storage';

import {
  REPLICATION_GATES,
  type EditorScene,
  type ReplicationFacts,
  type ReplicationGate,
} from './contracts';

export type GateStatus = 'open' | 'proposed' | 'confirmed';
export interface GateState {
  status: GateStatus;
  /** The agent's account of the phase, for the user to check. */
  summary?: string;
  proposedAt?: string;
  confirmedAt?: string;
  /** Why the user sent the phase back, for the agent to act on. */
  feedback?: string;
}
export interface ReplicationRun {
  runId: string;
  kind: 'replay' | 'calibrate';
  stage?: 'robot' | 'contact';
  at: string;
  episodes: number[];
  summary: unknown;
}
export interface ReplicationPlan {
  version: 1;
  scene: EditorScene;
  createdAt: string;
  updatedAt: string;
  facts: ReplicationFacts;
  gates: Record<ReplicationGate, GateState>;
  runs: ReplicationRun[];
}

const MAX_RUNS = 20;

const PHASE_GOALS: Record<ReplicationGate, string> = {
  facts:
    'Agree on what the recording shows: task, episodes, robots and joint mapping, table, objects, cameras, success predicates.',
  build:
    'Build the scene and match the recorded camera frames (compare_with_dataset), then check_scene.',
  robot:
    'Replay recorded actions and tune servo gains and joint damping until the joints track the recording.',
  contact:
    'Replay full episodes and tune object mass and friction until the task ends as recorded.',
  validate:
    'Replay the held-out episodes with the calibrated scene and report the numbers against the targets.',
};

function planFile(scene: EditorScene): string {
  return dataPath('mcp-replications', `project-${scene.projectId}-scene-${scene.sceneId}.json`);
}

export async function readReplication(scene: EditorScene): Promise<ReplicationPlan | null> {
  try {
    return JSON.parse(await readFile(planFile(scene), 'utf8')) as ReplicationPlan;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function writeReplication(plan: ReplicationPlan): Promise<void> {
  const file = planFile(plan.scene);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o750 });
  plan.updatedAt = new Date().toISOString();
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(plan, null, 2), { mode: 0o640 });
  await rename(temporary, file);
}

const openGates = (): Record<ReplicationGate, GateState> =>
  Object.fromEntries(REPLICATION_GATES.map((gate) => [gate, { status: 'open' }])) as Record<
    ReplicationGate,
    GateState
  >;

function previousGate(gate: ReplicationGate): ReplicationGate | null {
  const index = REPLICATION_GATES.indexOf(gate);
  return index > 0 ? REPLICATION_GATES[index - 1] : null;
}

/** Reopens every gate after `gate`, since their work rested on it. */
function reopenAfter(plan: ReplicationPlan, gate: ReplicationGate) {
  for (const later of REPLICATION_GATES.slice(REPLICATION_GATES.indexOf(gate) + 1)) {
    plan.gates[later] = { status: 'open' };
  }
}

export async function proposeReplication(
  scene: EditorScene,
  input: { gate: ReplicationGate; facts?: ReplicationFacts; summary: string },
): Promise<ReplicationPlan> {
  const now = new Date().toISOString();
  let plan = await readReplication(scene);
  if (input.gate === 'facts') {
    if (!input.facts) throw new Error('Give facts with the facts gate.');
    plan = plan
      ? { ...plan, facts: input.facts }
      : {
          version: 1,
          scene,
          createdAt: now,
          updatedAt: now,
          facts: input.facts,
          gates: openGates(),
          runs: [],
        };
    reopenAfter(plan, 'facts');
  } else {
    if (!plan) throw new Error('No replication plan yet. Propose the facts gate first.');
    if (input.facts) {
      throw new Error('Facts change only through the facts gate, which reopens every later gate.');
    }
    const before = previousGate(input.gate)!;
    if (plan.gates[before].status !== 'confirmed') {
      throw new Error(
        `The ${before} gate is ${plan.gates[before].status}; the user must confirm it before the ${input.gate} phase.`,
      );
    }
  }
  plan.gates[input.gate] = { status: 'proposed', summary: input.summary, proposedAt: now };
  await writeReplication(plan);
  return plan;
}

/** Only the editor user calls this: confirm a proposed gate, or send it back with feedback. */
export async function decideGate(
  scene: EditorScene,
  gate: ReplicationGate,
  action: 'confirm' | 'reopen',
  feedback?: string,
): Promise<ReplicationPlan> {
  const plan = await readReplication(scene);
  if (!plan) throw new Error('This scene has no replication plan.');
  const state = plan.gates[gate];
  if (action === 'confirm') {
    if (state.status !== 'proposed') {
      throw new Error(`The ${gate} gate is ${state.status}; the agent must propose it first.`);
    }
    plan.gates[gate] = { ...state, status: 'confirmed', confirmedAt: new Date().toISOString() };
  } else {
    plan.gates[gate] = {
      status: 'open',
      summary: state.summary,
      ...(feedback?.trim() ? { feedback: feedback.trim().slice(0, 2000) } : {}),
    };
    reopenAfter(plan, gate);
  }
  await writeReplication(plan);
  return plan;
}

export async function recordRun(scene: EditorScene, run: ReplicationRun): Promise<void> {
  const plan = await readReplication(scene);
  if (!plan) return;
  plan.runs = [...plan.runs, run].slice(-MAX_RUNS);
  await writeReplication(plan);
}

/** Throws unless `gate` is confirmed; without a plan there is nothing to enforce. */
export function requireGate(plan: ReplicationPlan | null, gate: ReplicationGate, purpose: string) {
  if (!plan) return;
  const status = plan.gates[gate].status;
  if (status !== 'confirmed') {
    throw new Error(
      `${purpose} waits for the user to confirm the ${gate} gate (it is ${status}). ${
        status === 'proposed'
          ? 'Ask the user to review it in the editor: MCP > Replicate.'
          : `Finish that phase and call propose_replication with gate ${gate}.`
      }`,
    );
  }
}

/** The plan as agents read it, with the phase to work on next. */
export function describeReplication(plan: ReplicationPlan | null) {
  if (!plan) {
    return {
      plan: null,
      next: 'No plan yet. Follow get_skill replicate_from_dataset phase intake, then propose_replication with gate facts.',
    };
  }
  const current = REPLICATION_GATES.find((gate) => plan.gates[gate].status !== 'confirmed');
  return {
    plan,
    next: current
      ? {
          phase: current,
          status: plan.gates[current].status,
          goal: PHASE_GOALS[current],
          ...(plan.gates[current].feedback ? { userFeedback: plan.gates[current].feedback } : {}),
          action:
            plan.gates[current].status === 'proposed'
              ? 'Wait: the user is reviewing this phase in the editor (MCP > Replicate). Do not start the next phase.'
              : `Read get_skill replicate_from_dataset phase ${current === 'facts' ? 'facts' : current}, do it, then propose_replication with gate ${current}.`,
        }
      : { phase: 'done', goal: 'Every gate is confirmed; the scene is replicated and calibrated.' },
  };
}

interface RunMetrics {
  meanRmseDeg?: number | null;
  successRate?: number | null;
}

/** The latest run's numbers for a gate against the plan's targets, so unmet targets are visible. */
export function targetCheck(plan: ReplicationPlan, gate: ReplicationGate) {
  const relevant = (run: ReplicationRun) =>
    gate === 'validate'
      ? run.kind === 'replay'
      : gate === 'robot' || gate === 'contact'
        ? run.kind === 'replay' || run.stage === gate
        : false;
  const run = [...plan.runs].reverse().find(relevant);
  if (!run) return {};
  const summary = run.summary as
    (RunMetrics & { fit?: { after?: RunMetrics }; holdout?: { after?: RunMetrics } }) | null;
  const metrics: RunMetrics | undefined =
    run.kind === 'calibrate'
      ? (summary?.holdout?.after ?? summary?.fit?.after)
      : (summary ?? undefined);
  if (!metrics) return {};
  const { targets } = plan.facts;
  const unmet: string[] = [];
  if (typeof metrics.meanRmseDeg === 'number' && metrics.meanRmseDeg > targets.jointRmseDeg) {
    unmet.push(`joint RMSE ${metrics.meanRmseDeg.toFixed(2)} deg > ${targets.jointRmseDeg} deg`);
  }
  if (
    gate !== 'robot' &&
    typeof metrics.successRate === 'number' &&
    metrics.successRate < targets.successRate
  ) {
    unmet.push(
      `success ${Math.round(metrics.successRate * 100)}% < ${Math.round(targets.successRate * 100)}%`,
    );
  }
  return {
    targetCheck: {
      runId: run.runId,
      episodes: run.episodes,
      meanRmseDeg: metrics.meanRmseDeg ?? null,
      successRate: metrics.successRate ?? null,
      met: unmet.length === 0,
      unmet,
    },
    ...(unmet.length
      ? {
          warning: `The latest run misses the targets (${unmet.join('; ')}). Say so in the summary, or improve the scene before the user confirms.`,
        }
      : {}),
  };
}
