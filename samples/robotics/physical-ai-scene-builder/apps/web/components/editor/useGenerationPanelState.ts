// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { RuntimeFile, Simulation } from '@mujoco-studio/mujoco';
import { usePhysics } from '@mujoco-studio/mujoco';
import {
  type ModelRandomizationRuleV1,
  type TeleoperationProfileV1,
  type TeleoperationRobotRandomizationV1,
  type TeleoperationSourceRandomizationV1,
  type TeleoperationStateCheckResultV1,
  type TeleoperationStateSnapshotV1,
} from '@mujoco-studio/types';
import { useNotice, useToast, type ToastTone } from '@mujoco-studio/ui';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';

import {
  defaultExtraObject,
  type ExtraObjectSettings,
  MAX_EXTRA_OBJECTS,
  useGenerationSettings,
} from '@/lib/generation/generationSettings';
import { sourceRandomizationFromSettings } from '@/lib/generation/sourceRandomization';
import {
  type ModelRandomizationPreset,
  modelRandomizationPresetRules,
  parseCustomModelRules,
  sceneBackdropBodyName,
  sceneLightAndCameraNames,
} from '@/lib/generation/modelRandomizationPresets';
import { findSceneGenerationCandidates } from '@/lib/generation/sceneCandidates';
import { requestError } from '@/lib/http/requestError';
import { randomUuid } from '@/lib/randomUuid';
import { noticeFromError } from '@/lib/notices';
import { exportSceneArchive } from '@/lib/scenes/sceneArchive';
import {
  BACKDROP_LIVE_RENDER_BUDGET_MS,
  backdropRenderNote,
  readBackdropRenderProgress,
} from '@/lib/teleoperation/backdropRender';
import { backdropNotReady } from '@/lib/editor/backdropProfile';
import { batchCommand, batchJobFileName, buildBatchJob } from '@/lib/teleoperation/batchJob';
import { isSessionBusyError } from '@/lib/teleoperation/sessionBusy';
import type { SkippedStateDeletion } from '@/lib/teleoperation/stateDeletion';
import { generationSessionProfile, teleoperationProfilesMatch } from '@/lib/teleoperation/profile';
import { useTeleoperationRuntime } from '../teleoperation/TeleoperationRuntimeProvider';
import {
  clampSceneCount,
  sceneCountHint,
  fingerprint,
  numberValue,
  preferredSourceBody,
  rangeError,
  responseFilename,
  sourceBodiesFromXml,
  statusTone,
  tiltRangeError,
  useInputConventionPreference,
  type RangeFields,
} from './generationPanelUtils';

export interface UseGenerationPanelStateArgs {
  sceneId?: number;
  sceneName: string;
  sceneXml: string;
  runtimeFiles: readonly RuntimeFile[];
  ready: boolean;
  documentDirty: boolean;
  selectedSourceBody?: string;
}

/**
 * The batch an SDK client last reported (`generate_dataset.py --workers`). It records on the
 * client's computer, so it never blocks the controls here; Generate only shows its progress.
 */
function reportedBatch<T extends { status: string }>(batch: T | null | undefined): T | null {
  return batch && batch.status !== 'idle' ? batch : null;
}

/**
 * Encapsulates Generate panel session/template matching, scene-randomization state, and the
 * scene-generation, streaming, and control-examples action handlers. Kept separate from
 * GenerationPanel.tsx so that file only has to own layout and composition.
 */
export function useGenerationPanelState({
  sceneId,
  sceneName,
  sceneXml,
  runtimeFiles,
  ready,
  documentDirty,
  selectedSourceBody,
}: UseGenerationPanelStateArgs) {
  const { getSimulation } = usePhysics();
  const {
    appendState,
    cancelStateCheck,
    checkStates,
    deleteState,
    deleteStates,
    error: runtimeError,
    lastMessageAt,
    prepareSession,
    retryRecording,
    selectState,
    session,
    snapshot,
    startStream,
    status,
    stopStream,
    streaming,
  } = useTeleoperationRuntime();
  const showNotice = useNotice();
  const showToast = useToast();
  const announce = (message: string, tone: ToastTone = 'success') => showToast({ tone, message });
  const reportKeptScenes = (skipped: readonly SkippedStateDeletion[]) => {
    if (skipped.length === 0) return;
    showNotice({
      tone: 'warning',
      title: 'Some generated scenes were kept',
      message: `${skipped.length} generated scene${skipped.length === 1 ? ' was' : 's were'} not deleted.`,
      details: skipped.map((item) => `${item.label}: ${item.reason}`),
      detailsLabel: 'Kept scenes',
    });
  };
  const [busy, setBusy] = useState(false);
  const [sceneCount, setSceneCount] = useState(1);
  const [generationProgress, setGenerationProgress] = useState<string | null>(null);
  const stopGenerationRef = useRef(false);
  const [startingWorker, setStartingWorker] = useState(false);
  // Outcomes of user actions appear as a toast (success, partial) or a notice dialog (failure).
  // Background session preparation reports through a dialog too, and a failure is remembered for
  // the inputs that caused it so the effect does not retry (and flicker) forever; the user retries
  // explicitly, or by changing the scene, control units, or randomized object.
  const [preparationFailure, setPreparationFailure] = useState<{
    key: string;
    message: string;
    /** Another session is in use; the user can end it and start here. */
    busy?: boolean;
  } | null>(null);
  // Set by "End it and start here": the next preparation may end a session that is in use.
  const replaceBusyRef = useRef(false);
  const [deleteStateDialogOpen, setDeleteStateDialogOpen] = useState(false);
  const [deleteStateTarget, setDeleteStateTarget] = useState<Pick<
    TeleoperationStateSnapshotV1,
    'stateId' | 'label'
  > | null>(null);
  const [bulkSelecting, setBulkSelecting] = useState(false);
  const [selectedStateIds, setSelectedStateIds] = useState<string[]>([]);
  const [bulkDeleteTarget, setBulkDeleteTarget] = useState<'selected' | 'all' | null>(null);
  // Latest Check scenes result per state, for the session that produced it.
  const [stateCheckRun, setStateCheckRun] = useState<{
    sessionId: string;
    results: Record<string, TeleoperationStateCheckResultV1>;
  } | null>(null);
  const [checkingScenes, setCheckingScenes] = useState(false);
  const [checkProgress, setCheckProgress] = useState<{ checked: number; total: number } | null>(
    null,
  );
  const [stoppingCheck, setStoppingCheck] = useState(false);
  const [batchEpisodesPerState, setBatchEpisodesPerState] = useState(5);
  const [batchWorkers, setBatchWorkers] = useState(4);
  const [batchCommandCopied, setBatchCommandCopied] = useState(false);
  const sceneKey = String(sceneId ?? 'new');
  // Randomization settings are kept per scene, so leaving Generate or editing the scene keeps them.
  const [settings, updateSettings] = useGenerationSettings(sceneKey);
  const {
    xRange,
    yRange,
    yawRange,
    rollRange,
    pitchRange,
    robotRange,
    modelPreset,
    customModelRulesText,
  } = settings;
  const setXRange = (value: RangeFields) => updateSettings({ xRange: value });
  const setYRange = (value: RangeFields) => updateSettings({ yRange: value });
  const setYawRange = (value: RangeFields) => updateSettings({ yawRange: value });
  const setRollRange = (value: RangeFields) => updateSettings({ rollRange: value });
  const setPitchRange = (value: RangeFields) => updateSettings({ pitchRange: value });
  const setRobotRange = (value: RangeFields) => updateSettings({ robotRange: value });
  const setModelPreset = (value: ModelRandomizationPreset) =>
    updateSettings({ modelPreset: value });
  const setCustomModelRulesText = (value: string) =>
    updateSettings({ customModelRulesText: value });
  const setExtraObjects = (value: ExtraObjectSettings[]) => updateSettings({ extraObjects: value });
  // Fingerprint of the scene as shown; a session for another fingerprint is for an earlier version.
  const [currentFingerprint, setCurrentFingerprint] = useState<{
    xml: string;
    files: readonly RuntimeFile[];
    value: string;
  } | null>(null);
  const sceneFingerprint =
    currentFingerprint &&
    currentFingerprint.xml === sceneXml &&
    currentFingerprint.files === runtimeFiles
      ? currentFingerprint.value
      : null;
  useEffect(() => {
    let cancelled = false;
    fingerprint(sceneXml, runtimeFiles).then((value) => {
      if (!cancelled) setCurrentFingerprint({ xml: sceneXml, files: runtimeFiles, value });
    });
    return () => {
      cancelled = true;
    };
  }, [runtimeFiles, sceneXml]);
  const [inputConvention, setInputConvention, inputConventionReady] =
    useInputConventionPreference(sceneKey);
  const sessionStartSceneRef = useRef<number | null>(null);

  const sourceBodies = useMemo(() => sourceBodiesFromXml(sceneXml), [sceneXml]);
  const movableSourceBodies = sourceBodies.filter((source) => source.movable);
  const activeSourceBody =
    movableSourceBodies.find((source) => source.body === selectedSourceBody)?.body ??
    preferredSourceBody(movableSourceBodies);
  // Extra objects must still exist, be movable, and not be the main object.
  const extraObjects = settings.extraObjects.filter(
    (object) =>
      object.body !== activeSourceBody &&
      movableSourceBodies.some((source) => source.body === object.body),
  );
  const addableSourceBodies = movableSourceBodies.filter(
    (source) =>
      source.body !== activeSourceBody &&
      !extraObjects.some((object) => object.body === source.body),
  );
  const addExtraObject = (body: string) => {
    if (extraObjects.length >= MAX_EXTRA_OBJECTS) return;
    setExtraObjects([...extraObjects, defaultExtraObject(body)]);
  };
  const updateExtraObject = (body: string, changes: Partial<ExtraObjectSettings>) =>
    setExtraObjects(
      extraObjects.map((object) => (object.body === body ? { ...object, ...changes } : object)),
    );
  const removeExtraObject = (body: string) =>
    setExtraObjects(extraObjects.filter((object) => object.body !== body));
  const preparationKey = `${sceneId ?? ''}|${inputConvention}|${activeSourceBody ?? ''}|${sceneXml}`;
  const currentFailure = preparationFailure?.key === preparationKey ? preparationFailure : null;
  const sceneStates = session?.states ?? [];
  const generatedStateCount = sceneStates.filter((state) => state.index > 0).length;
  const generatedCountHint = sceneCountHint(generatedStateCount);
  const activeState = session?.states.find((state) => state.stateId === session.activeStateId);
  const isRecording =
    session?.recording === 'recording' || snapshot?.header.recording === 'recording';
  const clientBatch = reportedBatch(session?.batch);
  const xError = rangeError('X', xRange);
  const yError = rangeError('Y', yRange);
  const yawError = rangeError('Yaw', yawRange);
  const rollError = tiltRangeError('Roll', rollRange);
  const pitchError = tiltRangeError('Pitch', pitchRange);
  const robotError = rangeError('Robot joints', robotRange);
  const extraObjectError =
    extraObjects
      .filter((object) => !object.shareZone)
      .flatMap((object) => [
        rangeError(`${object.body} X`, object.xRange),
        rangeError(`${object.body} Y`, object.yRange),
        rangeError(`${object.body} yaw`, object.yawRange),
        object.rollRange ? tiltRangeError(`${object.body} roll`, object.rollRange) : null,
        object.pitchRange ? tiltRangeError(`${object.body} pitch`, object.pitchRange) : null,
      ])
      .find((error) => error !== null) ?? null;
  // The profile is derived from the scene during render. A scene the chosen control units cannot
  // map (for example no SO-101 arm with SO-101 normalized units) must not crash the editor, so the
  // reason is reported as a Generate precondition instead.
  let template: ReturnType<Simulation['evaluationProfileTemplate']> | undefined;
  let templateError: string | null = null;
  try {
    template = getSimulation()?.evaluationProfileTemplate('teleoperation', inputConvention);
  } catch (reason) {
    templateError =
      reason instanceof Error ? reason.message : 'This scene cannot be used for generation.';
  }
  if (template && template.action.length === 0) {
    template = undefined;
    templateError = 'This scene has no actuators, so there is no robot to demonstrate with.';
  }
  const sceneTargets = useMemo(() => {
    const candidates = findSceneGenerationCandidates(sceneXml);
    return {
      bodies: candidates.destinationBodies.map((body) => body.body),
      lights: sceneLightAndCameraNames(sceneXml).lights,
      backdrop: sceneBackdropBodyName(sceneXml),
    };
  }, [sceneXml]);
  const customModelRules = useMemo(
    () => (modelPreset === 'custom' ? parseCustomModelRules(customModelRulesText) : null),
    [customModelRulesText, modelPreset],
  );
  const modelRulesError =
    customModelRules && !customModelRules.ok
      ? `Model randomization rules: ${customModelRules.error}`
      : null;
  const randomizationError =
    xError ??
    yError ??
    yawError ??
    rollError ??
    pitchError ??
    robotError ??
    extraObjectError ??
    modelRulesError;
  const sessionMatchesTemplate = Boolean(
    session &&
    sceneId &&
    template &&
    sceneFingerprint !== null &&
    session.sceneFingerprint === sceneFingerprint &&
    teleoperationProfilesMatch(
      session.profile,
      generationSessionProfile({
        sceneName,
        sceneId,
        sceneFingerprint,
        template,
        runtimeFiles,
        backdropBody: sceneTargets.backdrop,
      }),
    ),
  );
  const canGenerate = Boolean(
    ready &&
    inputConventionReady &&
    sceneId &&
    !documentDirty &&
    !isRecording &&
    !busy &&
    activeSourceBody &&
    template &&
    !randomizationError,
  );
  const canStartStreaming = Boolean(
    ready &&
    inputConventionReady &&
    sceneId &&
    !documentDirty &&
    !busy &&
    session &&
    sessionMatchesTemplate &&
    !streaming &&
    template,
  );
  const canStopStreaming = Boolean(session && !busy && streaming);
  const canResetEnvironment = Boolean(
    session && sessionMatchesTemplate && activeState && !isRecording && !busy,
  );
  // Retry works mid-recording: it discards the attempt and resets, keeping saved episodes.
  const canRetryEpisode = Boolean(
    session &&
    sessionMatchesTemplate &&
    activeState &&
    (isRecording || session.pendingRecording) &&
    !busy,
  );
  const canDownloadControlExamples = Boolean(session && sessionMatchesTemplate && !isRecording);
  const controlExamplesUrl = session
    ? `/api/teleoperation/sessions/${encodeURIComponent(session.sessionId)}/download`
    : '';

  function randomization(): TeleoperationSourceRandomizationV1 {
    return sourceRandomizationFromSettings(
      { ...settings, extraObjects },
      activeSourceBody,
      movableSourceBodies,
    );
  }

  function robotRandomization(): TeleoperationRobotRandomizationV1 | undefined {
    const degrees: [number, number] = [numberValue(robotRange.min), numberValue(robotRange.max)];
    return degrees[0] === 0 && degrees[1] === 0 ? undefined : { enabled: true, degrees };
  }

  function modelRules(): ModelRandomizationRuleV1[] {
    if (modelPreset === 'custom') return customModelRules?.ok ? customModelRules.rules : [];
    return modelRandomizationPresetRules(modelPreset, {
      bodies: sceneTargets.bodies,
      sourceBodies: activeSourceBody ? [activeSourceBody] : [],
      lights: sceneTargets.lights,
      cameras: template?.cameras.map((camera) => camera.camera) ?? [],
      // Only when the backdrop is actually rendered for this session.
      backdrop: runtimeFiles.some((file) => file.kind === 'splat') ? sceneTargets.backdrop : null,
    });
  }

  async function ensureSession(): Promise<void> {
    if (!sceneId || !template) throw new Error('Save and compile the scene before generating.');
    const backdropProblem = backdropNotReady(sceneTargets.backdrop, runtimeFiles);
    if (backdropProblem) throw new Error(backdropProblem);
    const sceneFingerprint = await fingerprint(sceneXml, runtimeFiles);
    const profile: TeleoperationProfileV1 = {
      ...generationSessionProfile({
        sceneName,
        sceneId,
        sceneFingerprint,
        template,
        runtimeFiles,
        backdropBody: sceneTargets.backdrop,
      }),
    };
    if (profile.backdrop) {
      // Interactive recordings render the backdrop live until a frame exceeds one capture frame,
      // then render the rest of that recording when it is saved.
      profile.backdropRenderBudget = { maxFrameTimeMs: BACKDROP_LIVE_RENDER_BUDGET_MS };
    }
    if (session && teleoperationProfilesMatch(session.profile, profile)) return;
    const archive = await exportSceneArchive(sceneXml, `${sceneName}-teleoperation`, runtimeFiles);
    const form = new FormData();
    form.append('sceneBundle', new File([archive], `${sceneName}.mujoco-scene`));
    form.append('profile', JSON.stringify(profile));
    setStartingWorker(true);
    const replaceBusy = replaceBusyRef.current;
    replaceBusyRef.current = false;
    try {
      await prepareSession(form, { replaceBusy });
    } finally {
      setStartingWorker(false);
    }
  }

  const hydrateSession = useEffectEvent(() => {
    if (
      !sceneId ||
      !ready ||
      !inputConventionReady ||
      documentDirty ||
      busy ||
      !template ||
      sceneFingerprint === null ||
      sessionMatchesTemplate ||
      currentFailure ||
      isRecording ||
      (!session && sessionStartSceneRef.current === sceneId) ||
      // A scanned room still loading: prepare once it has (runtimeFiles changes), not fail now.
      backdropNotReady(sceneTargets.backdrop, runtimeFiles) !== null
    ) {
      return;
    }
    const key = preparationKey;
    sessionStartSceneRef.current = sceneId;
    // The saved scene changed under a running stream: restart it on the edited scene instead of
    // leaving the native worker running the earlier version.
    const restartStreaming = Boolean(session && streaming);
    setBusy(true);
    (async () => {
      if (restartStreaming) await stopStream();
      await ensureSession();
      if (restartStreaming) {
        await startStream();
        announce('Streaming restarted with the edited scene.');
      }
    })()
      .then(() => setPreparationFailure(null))
      .catch((reason: unknown) => {
        sessionStartSceneRef.current = null;
        setPreparationFailure({
          key,
          message:
            reason instanceof Error ? reason.message : 'Generated scenes could not be loaded.',
          busy: isSessionBusyError(reason),
        });
      })
      .finally(() => setBusy(false));
  });

  function retryPreparation(): void {
    setPreparationFailure(null);
  }

  function replaceBusySession(): void {
    replaceBusyRef.current = true;
    setPreparationFailure(null);
  }

  const reportPreparationFailure = useEffectEvent(
    (failure: { message: string; busy?: boolean }) => {
      showNotice({
        tone: failure.busy ? 'warning' : 'error',
        title: failure.busy ? 'Another session is in use' : 'Worker not prepared',
        message: failure.message,
        actions: [
          failure.busy
            ? { label: 'End it and start here', onClick: replaceBusySession }
            : { label: 'Retry', onClick: retryPreparation },
        ],
      });
    },
  );
  useEffect(() => {
    if (currentFailure) reportPreparationFailure(currentFailure);
  }, [currentFailure]);

  useEffect(() => {
    if (runtimeError) showToast({ tone: 'warning', message: runtimeError });
  }, [runtimeError, showToast]);

  useEffect(() => {
    hydrateSession();
  }, [
    activeSourceBody,
    busy,
    documentDirty,
    isRecording,
    sceneFingerprint,
    ready,
    inputConventionReady,
    sceneId,
    session,
    sessionMatchesTemplate,
    streaming,
    template,
    currentFailure,
    runtimeFiles,
  ]);

  async function generateScene(): Promise<void> {
    if (!canGenerate) return;
    const count = clampSceneCount(sceneCount);
    setBusy(true);
    stopGenerationRef.current = false;
    let generated = 0;
    try {
      const sourceRandomization = randomization();
      await ensureSession();
      setPreparationFailure(null);
      let label = '';
      for (; generated < count && !stopGenerationRef.current; generated++) {
        if (count > 1) setGenerationProgress(`${generated + 1}/${count}`);
        const seed = Number.parseInt(randomUuid().slice(0, 8), 16);
        const state = await appendState(
          seed,
          sourceRandomization,
          modelRules(),
          robotRandomization(),
        );
        label = state.label;
      }
      announce(
        count === 1
          ? `${label} generated and shown in the viewport.`
          : `${generated} scene${generated === 1 ? '' : 's'} generated${
              generated < count ? ' (stopped)' : ''
            }; ${label} is shown in the viewport.`,
        generated < count ? 'info' : 'success',
      );
    } catch (reason) {
      if (isSessionBusyError(reason)) {
        setPreparationFailure({ key: preparationKey, message: reason.message, busy: true });
        return;
      }
      if (generated > 0) announce(`${generated} of ${count} scenes generated.`, 'warning');
      showNotice(
        noticeFromError(
          'Scene not generated',
          reason,
          'The scene could not be generated.',
          'Check the randomization settings and try again.',
        ),
      );
    } finally {
      setGenerationProgress(null);
      setBusy(false);
    }
  }

  function stopGeneratingScenes(): void {
    stopGenerationRef.current = true;
  }

  function beginDeleteState(target: Pick<TeleoperationStateSnapshotV1, 'stateId' | 'label'>): void {
    setDeleteStateTarget(target);
    setDeleteStateDialogOpen(true);
  }

  function cancelDeleteState(): void {
    if (busy) return;
    setDeleteStateDialogOpen(false);
    setDeleteStateTarget(null);
  }

  async function removeGeneratedScene(): Promise<void> {
    const target = deleteStateTarget;
    if (!target || busy) return;
    setBusy(true);
    try {
      await deleteState(target.stateId);
      setDeleteStateDialogOpen(false);
      setDeleteStateTarget(null);
      announce('Generated scene deleted.');
    } catch (reason) {
      showNotice(
        noticeFromError(
          'Generated scene not deleted',
          reason,
          'The generated scene could not be deleted.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function toggleBulkSelection(): void {
    setBulkSelecting((value) => !value);
    setSelectedStateIds([]);
  }

  function toggleStateSelected(stateId: string): void {
    setSelectedStateIds((ids) =>
      ids.includes(stateId) ? ids.filter((id) => id !== stateId) : [...ids, stateId],
    );
  }

  function selectAllGeneratedScenes(selected: boolean): void {
    setSelectedStateIds(
      selected ? sceneStates.filter((state) => state.index > 0).map((state) => state.stateId) : [],
    );
  }

  function beginBulkDelete(target: 'selected' | 'all'): void {
    setBulkDeleteTarget(target);
  }

  function cancelBulkDelete(): void {
    if (busy) return;
    setBulkDeleteTarget(null);
  }

  async function removeGeneratedScenes(): Promise<void> {
    const target = bulkDeleteTarget;
    if (!target || busy) return;
    setBusy(true);
    try {
      const result = await deleteStates(target === 'all' ? 'all' : selectedStateIds);
      setBulkDeleteTarget(null);
      setSelectedStateIds([]);
      setBulkSelecting(false);
      const count = result.deleted.length;
      announce(
        `${count} generated scene${count === 1 ? '' : 's'} deleted` +
          (result.skipped.length > 0 ? `; ${result.skipped.length} kept.` : '.'),
        result.skipped.length > 0 ? 'warning' : 'success',
      );
      reportKeptScenes(result.skipped);
    } catch (reason) {
      showNotice(
        noticeFromError(
          'Generated scenes not deleted',
          reason,
          'The generated scenes could not be deleted.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  // Check results for generated scenes that still exist, in list order.
  const sceneChecks =
    stateCheckRun && session && stateCheckRun.sessionId === session.sessionId
      ? sceneStates
          .filter((state) => state.index > 0 && stateCheckRun.results[state.stateId])
          .map((state) => ({ ...stateCheckRun.results[state.stateId]!, label: state.label }))
      : [];
  const failingStateIds = sceneChecks
    .filter((check) => !check.ok && check.level !== 'warning')
    .map((check) => check.stateId);
  // The check runs in the worker's own check process, so the scene stays usable meanwhile.
  const canCheckScenes = Boolean(
    session &&
    sessionMatchesTemplate &&
    generatedStateCount > 0 &&
    !isRecording &&
    !checkingScenes &&
    !busy,
  );

  async function checkScenes(): Promise<void> {
    if (!canCheckScenes || !session) return;
    const sessionId = session.sessionId;
    setCheckingScenes(true);
    setCheckProgress(null);
    const record = (results: readonly TeleoperationStateCheckResultV1[]) =>
      setStateCheckRun({
        sessionId,
        results: Object.fromEntries(results.map((result) => [result.stateId, result])),
      });
    try {
      const final = await checkStates('all', (status) => {
        setCheckProgress({ checked: status.checked, total: status.total });
        record(status.results);
      });
      record(final.results);
      const results = final.results;
      const failing = results.filter((result) => !result.ok && result.level !== 'warning').length;
      if (final.status === 'failed') {
        throw new Error(final.error ?? 'The scene check stopped unexpectedly.');
      }
      const checked = `${results.length} of ${final.total}`;
      announce(
        final.status === 'cancelled'
          ? `Check stopped after ${checked} scenes; ${failing} failed.`
          : failing === 0
            ? `All ${results.length} generated scene${results.length === 1 ? '' : 's'} passed the check. A pass does not guarantee a successful attempt.`
            : `${failing} of ${results.length} generated scenes failed the check.`,
        final.status === 'cancelled' ? 'info' : failing === 0 ? 'success' : 'warning',
      );
    } catch (reason) {
      showNotice(
        noticeFromError(
          'Scenes not checked',
          reason,
          'The generated scenes could not be checked.',
          'The check supports the SO-101 pick-and-place task (an SO-101 arm, an object, and a body named container).',
        ),
      );
    } finally {
      setCheckingScenes(false);
      setCheckProgress(null);
      setStoppingCheck(false);
    }
  }

  async function stopCheckingScenes(): Promise<void> {
    if (!checkingScenes || stoppingCheck) return;
    setStoppingCheck(true);
    try {
      await cancelStateCheck();
    } catch (reason) {
      setStoppingCheck(false);
      showNotice(
        noticeFromError('Check not stopped', reason, 'The scene check could not be stopped.'),
      );
    }
  }

  // Batch recording runs on the SDK client (`generate_dataset.py`); Generate only prepares the
  // states and settings as a command or a job file. Selected scenes win over all scenes.
  const selectedGeneratedStateIds = sceneStates
    .filter((state) => state.index > 0 && selectedStateIds.includes(state.stateId))
    .map((state) => state.stateId);
  const batchJobScope: 'selected' | 'all' =
    bulkSelecting && selectedGeneratedStateIds.length > 0 ? 'selected' : 'all';
  const batchJob =
    session && sessionMatchesTemplate && sceneId !== undefined && generatedStateCount > 0
      ? buildBatchJob({
          sceneId,
          sceneName,
          collectionId: session.collectionId,
          stateIds: batchJobScope === 'selected' ? selectedGeneratedStateIds : 'all',
          episodesPerState: batchEpisodesPerState,
          workers: batchWorkers,
        })
      : null;
  const batchJobCommand = batchJob ? batchCommand(batchJob) : null;

  async function copyBatchCommand(): Promise<void> {
    if (!batchJobCommand) return;
    try {
      await navigator.clipboard.writeText(batchJobCommand.command);
      setBatchCommandCopied(true);
      window.setTimeout(() => setBatchCommandCopied(false), 2_000);
    } catch (reason) {
      showNotice(noticeFromError('Command not copied', reason, 'Copy the command manually.'));
    }
  }

  function downloadBatchJob(): void {
    if (!batchJob) return;
    const url = URL.createObjectURL(
      new Blob([`${JSON.stringify(batchJob, null, 2)}\n`], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = batchJobFileName(batchJob);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function selectFailingScenes(): void {
    setBulkSelecting(true);
    setSelectedStateIds(failingStateIds);
  }

  /** Deletes the failing scenes and generates the same number with the current settings. */
  async function replaceFailingScenes(): Promise<void> {
    if (!canGenerate || checkingScenes || failingStateIds.length === 0) return;
    setBusy(true);
    stopGenerationRef.current = false;
    let generated = 0;
    let deleted: string[] = [];
    try {
      const result = await deleteStates(failingStateIds);
      deleted = result.deleted;
      reportKeptScenes(result.skipped);
      setStateCheckRun((run) =>
        run
          ? {
              ...run,
              results: Object.fromEntries(
                Object.entries(run.results).filter(([stateId]) => !deleted.includes(stateId)),
              ),
            }
          : run,
      );
      const sourceRandomization = randomization();
      for (; generated < deleted.length && !stopGenerationRef.current; generated++) {
        setGenerationProgress(`${generated + 1}/${deleted.length}`);
        const seed = Number.parseInt(randomUuid().slice(0, 8), 16);
        await appendState(seed, sourceRandomization, modelRules(), robotRandomization());
      }
      announce(
        `${deleted.length} failing scene${deleted.length === 1 ? '' : 's'} deleted, ${generated} regenerated` +
          (result.skipped.length > 0 ? `; ${result.skipped.length} kept` : '') +
          '. Check scenes again to test the new ones.',
      );
    } catch (reason) {
      if (deleted.length > 0) {
        announce(`${deleted.length} deleted, ${generated} regenerated.`, 'warning');
      }
      showNotice(
        noticeFromError(
          'Failing scenes not replaced',
          reason,
          'The failing scenes could not be replaced.',
        ),
      );
    } finally {
      setGenerationProgress(null);
      setBusy(false);
    }
  }

  async function runGenerationAction(
    action: () => Promise<unknown>,
    outcome: { success: string; failureTitle: string },
  ): Promise<void> {
    setBusy(true);
    try {
      await action();
      announce(outcome.success);
    } catch (reason) {
      showNotice(noticeFromError(outcome.failureTitle, reason, 'The scene action failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function selectGeneratedScene(stateId: string): Promise<void> {
    await runGenerationAction(() => selectState(stateId), {
      success: 'Generated scene shown in the viewport.',
      failureTitle: 'Generated scene not shown',
    });
  }

  async function resetEnvironment(): Promise<void> {
    await runGenerationAction(() => selectState(activeState?.stateId ?? ''), {
      success: 'Environment reset to its initial state.',
      failureTitle: 'Environment not reset',
    });
  }

  async function retryEpisode(): Promise<void> {
    if (!canRetryEpisode) return;
    await runGenerationAction(retryRecording, {
      success:
        'Attempt discarded; the robot and objects are back at the start. Saved episodes are kept.',
      failureTitle: 'Episode not retried',
    });
  }

  async function toggleStreaming(): Promise<void> {
    await runGenerationAction(streaming ? stopStream : startStream, {
      success: streaming ? 'Streaming stopped.' : 'Streaming started.',
      failureTitle: streaming ? 'Streaming not stopped' : 'Streaming not started',
    });
  }

  async function downloadControlExamples(): Promise<void> {
    if (!canDownloadControlExamples || !controlExamplesUrl || busy) return;
    setBusy(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2 * 60 * 1_000);
    try {
      const response = await fetch(controlExamplesUrl, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw await requestError(response, 'The control examples could not be downloaded.');
      }
      const contentType = response.headers
        .get('content-type')
        ?.split(';', 1)[0]
        .trim()
        .toLowerCase();
      if (contentType !== 'application/zip') {
        throw contentType === 'application/json'
          ? await requestError(response, 'The control examples could not be downloaded.')
          : new Error('The control examples response was not a ZIP archive.');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = responseFilename(response);
      anchor.style.display = 'none';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
      announce('Control examples downloaded.');
    } catch (reason) {
      showNotice(
        noticeFromError(
          'Control examples not downloaded',
          controller.signal.aborted
            ? new Error('The control examples download timed out after 2 minutes.')
            : reason,
          'The control examples could not be downloaded.',
          controller.signal.aborted ? 'Check that the server is responsive and retry.' : undefined,
        ),
      );
    } finally {
      window.clearTimeout(timeout);
      setBusy(false);
    }
  }

  const sceneSummary =
    generatedStateCount === 0
      ? 'Original scene'
      : `${generatedStateCount} generated scene${generatedStateCount === 1 ? '' : 's'}`;
  const captureStatusLabel = isRecording
    ? 'Client recording'
    : !session && status === 'error'
      ? 'Stream unavailable'
      : startingWorker || (!session && status === 'starting')
        ? 'Preparing'
        : !session
          ? 'Not ready'
          : !streaming
            ? 'Stopped'
            : status === 'error' || status === 'stale'
              ? 'Stream unavailable'
              : status === 'starting' || status === 'connecting'
                ? 'Connecting'
                : 'Streaming';
  const captureStatusTone =
    status === 'error' || (streaming && status === 'stale')
      ? 'text-danger'
      : isRecording || (streaming && status === 'connected')
        ? 'text-success'
        : statusTone(status);
  const captureSummary = isRecording
    ? `Client recording - ${activeState?.label ?? 'generated scene'}`
    : captureStatusLabel;
  // The stream reports render progress live; the summary covers a stopped stream.
  const streamBackdropProgress = readBackdropRenderProgress(snapshot?.header);
  const backdropNote = backdropRenderNote(
    streamBackdropProgress.backdropRenderStatus
      ? streamBackdropProgress
      : (session?.pendingRecording ?? session ?? {}),
  );
  const episodeCount = session?.episodes.length ?? 0;
  const episodeSummary = `${episodeCount} recorded episode${episodeCount === 1 ? '' : 's'}`;

  return {
    movableSourceBodies,
    activeSourceBody,
    extraObjects,
    addableSourceBodies,
    addExtraObject,
    updateExtraObject,
    removeExtraObject,
    extraObjectError,
    sceneStates,
    session,
    snapshot,
    status,
    streaming,
    runtimeError,
    lastMessageAt,
    isRecording,
    backdropNote,
    activeState,
    xRange,
    inputConvention,
    inputConventionReady,
    setInputConvention,
    setXRange,
    yRange,
    setYRange,
    yawRange,
    robotRange,
    setRobotRange,
    robotError,
    modelPreset,
    setModelPreset,
    customModelRulesText,
    setCustomModelRulesText,
    modelRulesError,
    setYawRange,
    rollRange,
    setRollRange,
    rollError,
    pitchRange,
    setPitchRange,
    pitchError,
    xError,
    yError,
    yawError,
    randomizationError,
    canGenerate,
    canStartStreaming,
    canStopStreaming,
    canResetEnvironment,
    canDownloadControlExamples,
    busy,
    startingWorker,
    templateError,
    deleteStateDialogOpen,
    deleteStateTarget,
    beginDeleteState,
    cancelDeleteState,
    generateScene,
    sceneCount,
    setSceneCount,
    generationProgress,
    generatedCountHint,
    stopGeneratingScenes,
    removeGeneratedScene,
    bulkSelecting,
    selectedStateIds,
    bulkDeleteTarget,
    generatedStateCount,
    toggleBulkSelection,
    toggleStateSelected,
    selectAllGeneratedScenes,
    beginBulkDelete,
    cancelBulkDelete,
    removeGeneratedScenes,
    sceneChecks,
    failingStateIds,
    canCheckScenes,
    checkingScenes,
    checkProgress,
    checkScenes,
    stoppingCheck,
    stopCheckingScenes,
    selectFailingScenes,
    replaceFailingScenes,
    selectGeneratedScene,
    resetEnvironment,
    canRetryEpisode,
    retryEpisode,
    toggleStreaming,
    downloadControlExamples,
    sceneSummary,
    captureStatusLabel,
    captureStatusTone,
    captureSummary,
    episodeSummary,
    clientBatch,
    batchJob,
    batchJobCommand,
    batchJobScope,
    batchEpisodesPerState,
    setBatchEpisodesPerState,
    batchWorkers,
    setBatchWorkers,
    batchCommandCopied,
    copyBatchCommand,
    downloadBatchJob,
  };
}
