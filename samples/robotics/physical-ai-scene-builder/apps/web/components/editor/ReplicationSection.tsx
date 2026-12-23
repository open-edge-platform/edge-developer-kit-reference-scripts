// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { Button, cn } from '@mujoco-studio/ui';
import { useState } from 'react';

import { REPLICATION_GATES, type ReplicationGate } from '@/lib/mcp/contracts';
import type { ReplicationPlan } from '@/lib/mcp/replication';

const GATE_TITLES: Record<ReplicationGate, string> = {
  facts: 'Facts',
  build: 'Build',
  robot: 'Robot tracking',
  contact: 'Contact',
  validate: 'Validate',
};

const STATUS_STYLES = {
  open: 'text-muted',
  proposed: 'text-yellow-400',
  confirmed: 'text-green-400',
} as const;

function numbers(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const summary = value as Record<string, unknown>;
  const parts = [
    typeof summary.meanRmseDeg === 'number' && `RMSE ${summary.meanRmseDeg.toFixed(2)}°`,
    typeof summary.meanRmseMm === 'number' && `${summary.meanRmseMm.toFixed(1)} mm`,
    typeof summary.successRate === 'number' && `success ${Math.round(summary.successRate * 100)}%`,
  ].filter(Boolean);
  return parts.join(' · ');
}

/**
 * The replication plan for the open scene: what the agent proposes at each gate, for the user to
 * confirm or send back. Only this editor (its token) can decide; agents can only propose.
 */
export function ReplicationSection({
  plan,
  onDecide,
}: {
  plan: ReplicationPlan | null;
  onDecide: (
    gate: ReplicationGate,
    action: 'confirm' | 'reopen',
    feedback?: string,
  ) => Promise<void>;
}) {
  const [feedback, setFeedback] = useState('');
  const [deciding, setDeciding] = useState(false);
  if (!plan) {
    return (
      <section aria-label="Replication plan" className="space-y-1">
        <span className="text-muted">Replicate from recordings</span>
        <p className="text-[11px] text-muted">
          No plan yet. Share recordings and ask the agent to replicate them; it proposes each phase
          here for you to confirm.
        </p>
      </section>
    );
  }
  const { facts } = plan;
  const decide = async (gate: ReplicationGate, action: 'confirm' | 'reopen') => {
    setDeciding(true);
    try {
      await onDecide(gate, action, action === 'reopen' ? feedback : undefined);
      setFeedback('');
    } finally {
      setDeciding(false);
    }
  };
  return (
    <section aria-label="Replication plan" className="space-y-2">
      <span className="text-muted">Replicate from recordings</span>
      <ol className="divide-y divide-border rounded border border-border">
        {REPLICATION_GATES.map((gate) => {
          const state = plan.gates[gate];
          return (
            <li key={gate} className="space-y-1.5 px-3 py-2">
              <div className="flex items-center justify-between">
                <span>{GATE_TITLES[gate]}</span>
                <span className={cn('text-[11px]', STATUS_STYLES[state.status])}>
                  {state.status === 'proposed' ? 'waiting for you' : state.status}
                </span>
              </div>
              {state.summary && state.status !== 'open' && (
                <p className="whitespace-pre-wrap break-words text-[11px] text-muted">
                  {state.summary}
                </p>
              )}
              {state.feedback && state.status === 'open' && (
                <p className="break-words text-[11px] text-muted">
                  Your feedback: {state.feedback}
                </p>
              )}
              {state.status === 'proposed' && (
                <div className="space-y-1.5">
                  <textarea
                    aria-label={`Feedback on ${GATE_TITLES[gate]}`}
                    placeholder="What should the agent change? (only when sending it back)"
                    value={feedback}
                    rows={2}
                    maxLength={2000}
                    onChange={(event) => setFeedback(event.target.value)}
                    className="w-full border border-border bg-surface-raised p-1.5"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 text-[11px]"
                      disabled={deciding || !feedback.trim()}
                      onClick={() => void decide(gate, 'reopen')}
                    >
                      Send back
                    </Button>
                    <Button
                      size="sm"
                      className="h-6 text-[11px]"
                      disabled={deciding}
                      onClick={() => void decide(gate, 'confirm')}
                    >
                      Confirm
                    </Button>
                  </div>
                </div>
              )}
              {state.status === 'confirmed' && (
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 text-[11px]"
                    disabled={deciding}
                    title="Reopen this phase and every phase after it"
                    onClick={() => void decide(gate, 'reopen')}
                  >
                    Reopen
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <details className="rounded border border-border bg-surface-raised">
        <summary className="cursor-pointer px-3 py-2 text-muted">Facts</summary>
        <dl className="space-y-1 px-3 pb-2 text-[11px]">
          <dt className="text-muted">Task</dt>
          <dd>{facts.task}</dd>
          <dt className="text-muted">Recordings</dt>
          <dd>
            {facts.datasets.map((dataset) => dataset.name).join(', ')} · fit episodes{' '}
            {facts.episodes.fit.join(', ')}
            {facts.episodes.holdout.length > 0 &&
              ` · held out ${facts.episodes.holdout.join(', ')}`}{' '}
            · unit {facts.unit}
          </dd>
          <dt className="text-muted">Robots</dt>
          <dd>
            {facts.robots
              .map((robot) => `${robot.recordedPrefix || '(all)'} → ${robot.sceneRobot}`)
              .join(', ')}
          </dd>
          {facts.table && (
            <>
              <dt className="text-muted">Table</dt>
              <dd>
                {facts.table.width} × {facts.table.depth} m, top at {facts.table.height} m (
                {facts.table.source})
              </dd>
            </>
          )}
          <dt className="text-muted">Objects</dt>
          <dd>
            <ul>
              {facts.objects.map((object) => (
                <li key={object.name}>
                  {object.name}: {object.description}
                  {object.size && ` · ${object.size.join(' × ')} m`}
                  {object.massKg !== undefined && ` · ${object.massKg} kg`}
                  <span
                    className={object.source === 'estimated' ? 'text-yellow-400' : 'text-muted'}
                  >
                    {' '}
                    ({object.source})
                  </span>
                </li>
              ))}
            </ul>
          </dd>
          <dt className="text-muted">Targets</dt>
          <dd>
            joints ≤ {facts.targets.jointRmseDeg}° / {facts.targets.jointRmseMm} mm · success ≥{' '}
            {Math.round(facts.targets.successRate * 100)}% · edge F1 ≥ {facts.targets.edgeF1}
          </dd>
          {facts.openQuestions.length > 0 && (
            <>
              <dt className="text-muted">Open questions</dt>
              <dd>
                <ul className="list-disc pl-4">
                  {facts.openQuestions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ul>
              </dd>
            </>
          )}
        </dl>
      </details>
      {plan.runs.length > 0 && (
        <ul aria-label="Recent replays" className="space-y-0.5 text-[11px] text-muted">
          {plan.runs
            .slice(-3)
            .reverse()
            .map((run) => {
              const summary = run.summary as { fit?: { after?: unknown } } | undefined;
              return (
                <li key={run.runId}>
                  {run.kind === 'calibrate' ? `Calibrated ${run.stage}` : 'Replayed'} episodes{' '}
                  {run.episodes.join(', ')}
                  {': '}
                  {numbers(run.kind === 'calibrate' ? summary?.fit?.after : run.summary)}
                </li>
              );
            })}
        </ul>
      )}
    </section>
  );
}
