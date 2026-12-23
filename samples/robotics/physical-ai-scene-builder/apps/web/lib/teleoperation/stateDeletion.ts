// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type {
  TeleoperationEpisodeSummaryV1,
  TeleoperationPendingRecordingV1,
  TeleoperationStateSnapshotV1,
} from '@mujoco-studio/types';

export const MAX_STATE_IDS_PER_REQUEST = 10_000;
const STATE_ID_PATTERN = /^state-\d{6,}$/;

export interface SkippedStateDeletion {
  stateId: string;
  label: string;
  reason: string;
}

export interface StateDeletionPlan {
  deletable: string[];
  skipped: SkippedStateDeletion[];
}

export interface StateDeletionResult extends StateDeletionPlan {
  deleted: string[];
}

/**
 * Splits a bulk request into generated scenes that can be deleted and ones that must stay: the
 * original scene, scenes with recorded episodes, and the scene of a pending recording.
 */
export function planGeneratedStateDeletion(
  states: readonly Pick<TeleoperationStateSnapshotV1, 'stateId' | 'label' | 'index'>[],
  episodes: readonly Pick<TeleoperationEpisodeSummaryV1, 'stateId'>[],
  pendingRecording: Pick<TeleoperationPendingRecordingV1, 'stateId'> | null,
  requested: readonly string[] | 'all',
): StateDeletionPlan {
  const byId = new Map(states.map((state) => [state.stateId, state]));
  const ids =
    requested === 'all'
      ? states.filter((state) => state.index > 0).map((state) => state.stateId)
      : [...new Set(requested)];
  const withEpisodes = new Set(episodes.map((episode) => episode.stateId));
  const plan: StateDeletionPlan = { deletable: [], skipped: [] };
  for (const stateId of ids) {
    const state = byId.get(stateId);
    if (!state) {
      plan.skipped.push({ stateId, label: stateId, reason: 'Not a scene in this session.' });
    } else if (state.index === 0) {
      plan.skipped.push({ stateId, label: state.label, reason: 'The original scene is kept.' });
    } else if (withEpisodes.has(stateId)) {
      plan.skipped.push({
        stateId,
        label: state.label,
        reason: 'Recorded episodes use this scene; delete them first.',
      });
    } else if (pendingRecording?.stateId === stateId) {
      plan.skipped.push({
        stateId,
        label: state.label,
        reason: 'A stopped recording on this scene is waiting to be saved or discarded.',
      });
    } else {
      plan.deletable.push(stateId);
    }
  }
  return plan;
}

/** Parses `{ stateIds: string[] }` or `{ all: true }`; returns null for anything else. */
export function parseStateDeletionRequest(body: unknown): readonly string[] | 'all' | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const value = body as { stateIds?: unknown; all?: unknown };
  if (value.all === true && value.stateIds === undefined) return 'all';
  if (
    value.all === undefined &&
    Array.isArray(value.stateIds) &&
    value.stateIds.length > 0 &&
    value.stateIds.length <= MAX_STATE_IDS_PER_REQUEST &&
    value.stateIds.every((id) => typeof id === 'string' && STATE_ID_PATTERN.test(id))
  ) {
    return value.stateIds as string[];
  }
  return null;
}
