// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import type { RuntimeFile } from '@mujoco-studio/mujoco';
import { virtualRobotCapabilities } from '@mujoco-studio/payload/robot-capabilities';
import type { EvaluationInputConventionV1 } from '@mujoco-studio/types';
import { Button, cn, DeleteDialog, Panel, PanelBody, PanelHeader } from '@mujoco-studio/ui';
import {
  ChevronRight,
  Crosshair,
  Download,
  ListChecks,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  SquareCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { TeleoperationReviewPanel } from '../teleoperation/TeleoperationReviewPanel';
import { AccordionSection as SharedAccordionSection } from './AccordionGroup';
import {
  AccordionSection,
  GENERATE_SECTION_IDS,
  RangeTable,
  WorkerStartupNotice,
} from './GenerationPanelControls';
import { ModelSampleList } from './ModelRandomizationControls';
import {
  CarryOverNotice,
  EarlierVersionView,
  SceneVersionPicker,
  useSceneVersions,
  versionCounts,
} from './GenerationVersions';
import {
  clampSceneCount,
  MAX_SCENES_PER_GENERATE,
  rangeError,
  saveInputConventionPreference,
  tiltRangeError,
} from './generationPanelUtils';
import { MAX_EXTRA_OBJECTS, type RangeFields } from '@/lib/generation/generationSettings';
import {
  yawFromRange,
  zoneColor,
  zoneFromRanges,
  zoneSizeLabel,
} from '@/lib/generation/randomizationZone';
import { ToggleSwitch } from './ToggleSwitch';
import { useGenerationPanelState } from './useGenerationPanelState';
import { SimulationPanel } from './SimulationPanel';
import {
  VirtualCamerasBadge,
  VirtualCamerasPanel,
  VirtualRobotBadge,
  VirtualRobotPanel,
  VirtualSo101Provider,
} from './VirtualSo101Panel';
import { useEditorStore } from '@/lib/store/editorStore';

/** Viewport picking stage in Generate; only the randomized (source) object is picked. */
export type GenerationPickStage = 'source';

interface GenerationPanelProps {
  sceneId?: number;
  sceneName: string;
  sceneXml: string;
  runtimeFiles: readonly RuntimeFile[];
  ready: boolean;
  documentDirty: boolean;
  /** Why the scene's saved home pose is invalid; it blocks saving, so Generate explains it. */
  homePoseError?: string | null;
  selectedSourceBody?: string;
  generationPickStage: GenerationPickStage | null;
  onSourceBodyChange: (body: string | undefined) => void;
  onBeginViewportSelection: (stage: GenerationPickStage) => void;
  onCancelViewportSelection: () => void;
  episodeCameraHost?: HTMLDivElement | null;
  episodeStatsHost?: HTMLDivElement | null;
}

const LABEL_CLASS = 'text-[10px] font-medium uppercase tracking-[0.14em] text-muted';
const SELECT_CLASS =
  'h-7 min-w-0 border border-border bg-background px-2 text-[11px] text-foreground disabled:opacity-60';
const SMALL_BUTTON_CLASS = 'h-7 gap-1 px-2 text-[10px] [&_svg]:size-3.5';

/**
 * Generate: stream the selected scene to a recording client, sample randomized scenes, and review
 * recorded episodes. Laid out like Simulate: a stream switch on top, details in sections below.
 */
export function GenerationPanel({
  sceneId,
  sceneName,
  sceneXml,
  runtimeFiles,
  ready,
  documentDirty,
  homePoseError,
  selectedSourceBody,
  generationPickStage,
  onSourceBodyChange,
  onBeginViewportSelection,
  onCancelViewportSelection,
  episodeCameraHost,
  episodeStatsHost,
}: GenerationPanelProps) {
  const g = useGenerationPanelState({
    sceneId,
    sceneName,
    sceneXml,
    runtimeFiles,
    ready,
    documentDirty,
    selectedSourceBody,
  });
  const session = g.session;
  const currentCollectionId = session?.collectionId ?? null;
  const sceneVersions = useSceneVersions(
    sceneId,
    currentCollectionId,
    `${session?.states.length ?? 0}:${session?.episodes.length ?? 0}`,
  );
  const [viewedVersionId, setViewedVersionId] = useState('');
  const [showExactValues, setShowExactValues] = useState(false);
  const viewedVersion = sceneVersions.earlier.find(
    (version) => version.collectionId === viewedVersionId,
  );
  const mergeableVersions = sceneVersions.earlier.filter((version) => version.mergeable);
  const currentLabel = session
    ? versionCounts({
        generatedCount: g.sceneStates.filter((state) => state.index > 0).length,
        episodeCount: session.episodes.filter(
          (episode) => episode.status === 'recorded' && episode.frameCount > 0,
        ).length,
      })
    : 'not loaded yet';

  const problems = [
    !sceneId && 'Save this scene first.',
    documentDirty && 'Save scene changes first.',
    g.templateError &&
      `${g.templateError} ${
        g.inputConvention === 'so101-normalized'
          ? 'Add an SO-101 arm, or switch Control units to Scene-native (raw).'
          : 'Add an actuated robot and save the scene.'
      }`,
    homePoseError && `${homePoseError} Saving is blocked until then.`,
    g.randomizationError,
  ].filter((problem): problem is string => Boolean(problem));
  const streamPending = g.busy || g.status === 'stopping';
  const sourceSummary = g.activeSourceBody
    ? `${g.activeSourceBody} · ±${Math.max(
        Math.abs(Number(g.xRange.min) || 0),
        Math.abs(Number(g.xRange.max) || 0),
        Math.abs(Number(g.yRange.min) || 0),
        Math.abs(Number(g.yRange.max) || 0),
      )} cm`
    : 'No movable object';

  return (
    <Panel className="w-full border-0">
      <PanelHeader
        title="Generate"
        actions={
          <span
            role="status"
            aria-label="Generate status"
            className={cn('text-[10px] uppercase tracking-[0.12em]', g.captureStatusTone)}
          >
            {g.captureStatusLabel}
          </span>
        }
      />
      <PanelBody className="p-0">
        {g.startingWorker && <WorkerStartupNotice />}
        <SceneVersionPicker
          currentLabel={currentLabel}
          earlier={sceneVersions.earlier}
          value={viewedVersion ? viewedVersion.collectionId : ''}
          onChange={setViewedVersionId}
        />
        {viewedVersion ? (
          <EarlierVersionView
            key={viewedVersion.collectionId}
            collectionId={viewedVersion.collectionId}
            episodeCameraHost={episodeCameraHost}
            episodeStatsHost={episodeStatsHost}
            onBack={() => setViewedVersionId('')}
            onDeleted={() => {
              setViewedVersionId('');
              sceneVersions.reload();
            }}
          />
        ) : (
          <>
            <section aria-label="Stream" className="space-y-3 border-b border-border px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-foreground">Stream to client</p>
                  <span
                    role="status"
                    aria-label="Stream status"
                    aria-live="polite"
                    className={cn(
                      'flex items-center gap-1 text-[10px] uppercase tracking-[0.12em]',
                      g.captureStatusTone,
                    )}
                  >
                    {streamPending ? (
                      <LoaderCircle className="size-3 animate-spin" />
                    ) : (
                      g.isRecording && (
                        <span className="size-1.5 animate-pulse rounded-full bg-current" />
                      )
                    )}
                    {g.captureStatusLabel}
                  </span>
                </div>
                <ToggleSwitch
                  checked={g.streaming}
                  disabled={g.streaming ? !g.canStopStreaming : !g.canStartStreaming}
                  label="Stream to client"
                  onToggle={() => void g.toggleStreaming()}
                  title="Streams the selected scene to a recording client (teleoperation or a scripted policy)"
                />
              </div>

              <dl className="space-y-1.5 text-[10px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted">
                    <label htmlFor="generate-control-units">Units</label>
                  </dt>
                  <dd>
                    <select
                      id="generate-control-units"
                      aria-label="Control units"
                      className={SELECT_CLASS}
                      disabled={!g.inputConventionReady || g.isRecording || g.streaming || g.busy}
                      onChange={(event) => {
                        const convention = event.target.value as EvaluationInputConventionV1;
                        g.setInputConvention(convention);
                        saveInputConventionPreference(String(sceneId ?? 'new'), convention);
                      }}
                      value={g.inputConvention}
                    >
                      <option value="so101-normalized">SO-101 normalized</option>
                      <option value="raw">Scene-native (raw)</option>
                    </select>
                  </dd>
                </div>
                {g.isRecording && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted">Recording</dt>
                    <dd className="text-foreground">Step {g.snapshot?.header.stepId ?? 0}</dd>
                  </div>
                )}
              </dl>

              <div className="flex gap-1.5">
                {g.canRetryEpisode ? (
                  <Button
                    aria-label="Retry episode"
                    className={cn(SMALL_BUTTON_CLASS, 'flex-1')}
                    onClick={() => void g.retryEpisode()}
                    size="sm"
                    title="Discard this attempt and put the robot and objects back at the start; saved episodes stay"
                    type="button"
                    variant="outline"
                  >
                    <RotateCcw />
                    Retry episode
                  </Button>
                ) : (
                  <Button
                    aria-label="Reset environment"
                    className={cn(SMALL_BUTTON_CLASS, 'flex-1')}
                    disabled={!g.canResetEnvironment}
                    onClick={() => void g.resetEnvironment()}
                    size="sm"
                    title="Restore the selected scene in the worker"
                    type="button"
                    variant="outline"
                  >
                    <RotateCcw />
                    Reset
                  </Button>
                )}
                <Button
                  aria-label="Download control examples"
                  className={cn(SMALL_BUTTON_CLASS, 'flex-1')}
                  disabled={!g.canDownloadControlExamples || g.busy}
                  onClick={() => void g.downloadControlExamples()}
                  size="sm"
                  title="Download Python client examples and the connection file"
                  type="button"
                  variant="outline"
                >
                  <Download />
                  Client examples
                </Button>
              </div>

              {g.backdropNote && (
                <p role="status" aria-label="Backdrop rendering" className="text-[10px] text-muted">
                  {g.backdropNote}
                </p>
              )}
            </section>

            <DriverSection
              sceneXml={sceneXml}
              // Preparing the worker on open is not streaming; only a started stream hands the
              // robot to the external driver.
              streamActive={g.streaming}
              streamConnected={g.streaming && g.status === 'connected'}
            />

            <AccordionSection
              title="Scene randomization"
              summary={g.randomizationError ? 'Invalid range' : sourceSummary}
              summaryTone={g.randomizationError ? 'text-danger' : 'text-muted'}
              sectionId="scene"
            >
              <div className="space-y-3 px-3 pb-3">
                <div className="flex items-center gap-1.5">
                  <label
                    className="w-12 shrink-0 text-[10px] text-muted"
                    htmlFor="randomized-object"
                  >
                    Object
                  </label>
                  <select
                    id="randomized-object"
                    aria-label="Object to randomize"
                    className={cn(SELECT_CLASS, 'flex-1')}
                    disabled={g.isRecording || g.movableSourceBodies.length === 0}
                    value={g.activeSourceBody}
                    onChange={(event) => onSourceBodyChange(event.target.value || undefined)}
                  >
                    {g.movableSourceBodies.length === 0 && (
                      <option value="">No movable objects</option>
                    )}
                    {g.movableSourceBodies.map((source) => (
                      <option key={source.body} value={source.body}>
                        {source.body}
                      </option>
                    ))}
                  </select>
                  <Button
                    aria-label="Pick object in viewport"
                    className="size-7"
                    disabled={
                      !ready || documentDirty || g.isRecording || g.movableSourceBodies.length === 0
                    }
                    onClick={() => onBeginViewportSelection('source')}
                    size="icon"
                    title="Pick object in viewport"
                    variant={generationPickStage === 'source' ? 'primary' : 'outline'}
                  >
                    <Crosshair />
                  </Button>
                </div>
                {generationPickStage === 'source' && (
                  <div className="flex items-center justify-between gap-2 border border-info/50 bg-info/10 px-2 py-1.5 text-[10px] text-info">
                    <span>Click a movable object in the viewport.</span>
                    <Button size="sm" variant="ghost" onClick={onCancelViewportSelection}>
                      Cancel
                    </Button>
                  </div>
                )}
                <ZoneSummary
                  xRange={g.xRange}
                  yRange={g.yRange}
                  yawRange={g.yawRange}
                  locked={g.isRecording}
                />
                <ExtraObjectList g={g} />
                <RangeTable
                  disabled={g.isRecording}
                  rows={[
                    {
                      label: 'X (cm)',
                      range: g.xRange,
                      error: g.xError,
                      onChange: g.setXRange,
                    },
                    {
                      label: 'Y (cm)',
                      range: g.yRange,
                      error: g.yError,
                      onChange: g.setYRange,
                    },
                    {
                      label: 'Yaw (deg)',
                      range: g.yawRange,
                      error: g.yawError,
                      onChange: g.setYawRange,
                    },
                    {
                      label: 'Robot joints (deg)',
                      range: g.robotRange,
                      error: g.robotError,
                      onChange: g.setRobotRange,
                      hint: 'Offsets each arm joint (not the gripper) from its authored start pose. 0 to 0 keeps the authored pose.',
                    },
                  ]}
                />
                <button
                  type="button"
                  aria-expanded={showExactValues}
                  className="flex items-center gap-1 text-[10px] text-muted hover:text-foreground"
                  onClick={() => setShowExactValues((open) => !open)}
                >
                  <ChevronRight
                    className={cn('size-3 transition-transform', showExactValues && 'rotate-90')}
                  />
                  Exact values
                </button>
                {showExactValues && (
                  <RangeTable
                    disabled={g.isRecording}
                    rows={[
                      {
                        label: 'Roll (deg)',
                        range: g.rollRange,
                        error: g.rollError,
                        onChange: g.setRollRange,
                        hint: 'Tilt about the object’s own X axis, within ±90°. 0 to 0 keeps it upright. Poses that topple are redrawn.',
                      },
                      {
                        label: 'Pitch (deg)',
                        range: g.pitchRange,
                        error: g.pitchError,
                        onChange: g.setPitchRange,
                        hint: 'Tilt about the object’s own Y axis, within ±90°. 0 to 0 keeps it upright. Poses that topple are redrawn.',
                      },
                      ...g.extraObjects
                        .filter((object) => !object.shareZone)
                        .flatMap((object) =>
                          (
                            [
                              ['X (cm)', 'xRange'],
                              ['Y (cm)', 'yRange'],
                              ['Yaw (deg)', 'yawRange'],
                              ['Roll (deg)', 'rollRange'],
                              ['Pitch (deg)', 'pitchRange'],
                            ] as const
                          ).map(([label, key]) => {
                            const range = object[key] ?? { min: '0', max: '0' };
                            const tilt = key === 'rollRange' || key === 'pitchRange';
                            return {
                              label: `${object.body} ${label}`,
                              hint: `${object.body} ${label}`,
                              range,
                              error: (tilt ? tiltRangeError : rangeError)(
                                `${object.body} ${label}`,
                                range,
                              ),
                              onChange: (next: RangeFields) =>
                                g.updateExtraObject(object.body, { [key]: next }),
                            };
                          }),
                        ),
                    ]}
                  />
                )}
              </div>

              <section
                aria-label="Generate scenes"
                className="space-y-2 border-t border-border px-3 py-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className={LABEL_CLASS}>Generate</h3>
                  <div className="flex items-center gap-1.5">
                    <input
                      aria-label="Scenes to generate"
                      className="h-7 w-14 rounded border border-border bg-background px-1.5 text-[10px]"
                      disabled={g.busy}
                      max={MAX_SCENES_PER_GENERATE}
                      min={1}
                      onChange={(event) =>
                        g.setSceneCount(clampSceneCount(event.target.valueAsNumber))
                      }
                      title="How many randomized scenes one click samples"
                      type="number"
                      value={g.sceneCount}
                    />
                    {g.generationProgress ? (
                      <Button
                        aria-label="Stop generating scenes"
                        className={SMALL_BUTTON_CLASS}
                        onClick={g.stopGeneratingScenes}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <LoaderCircle className="animate-spin" />
                        Stop {g.generationProgress}
                      </Button>
                    ) : (
                      <Button
                        aria-label="Generate scene"
                        className={SMALL_BUTTON_CLASS}
                        disabled={!g.canGenerate}
                        onClick={() => void g.generateScene()}
                        size="sm"
                        title="Sample new randomized scenes"
                        type="button"
                      >
                        {g.busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                        {g.busy ? 'Generating' : 'Generate'}
                      </Button>
                    )}
                  </div>
                </div>
                {g.generatedCountHint && (
                  <p aria-label="Scene count hint" className="text-[10px] text-muted">
                    {g.generatedCountHint}
                  </p>
                )}
                {session?.carryOver && <CarryOverNotice carryOver={session.carryOver} />}
                {g.sceneStates.length > 0 && (
                  <>
                    <div className="flex gap-1.5">
                      <select
                        id="generated-scene"
                        aria-label="Generated scene"
                        className={cn(SELECT_CLASS, 'flex-1')}
                        disabled={g.isRecording || g.busy}
                        value={session?.activeStateId}
                        onChange={(event) => void g.selectGeneratedScene(event.target.value)}
                      >
                        {g.sceneStates.map((state) => (
                          <option key={state.stateId} value={state.stateId}>
                            {state.index === 0 ? `${state.stateId} · Original scene` : state.label}
                            {state.origin ? ' · carried over' : ''}
                          </option>
                        ))}
                      </select>
                      {g.generatedStateCount > 0 && <CheckScenesButton g={g} />}
                      <Button
                        aria-label="Delete generated scene"
                        className="size-7"
                        disabled={
                          g.isRecording || g.busy || !g.activeState || g.activeState.index === 0
                        }
                        onClick={() => {
                          if (!g.activeState || g.activeState.index === 0) return;
                          g.beginDeleteState({
                            stateId: g.activeState.stateId,
                            label: g.activeState.label,
                          });
                        }}
                        size="icon"
                        title="Delete generated scene"
                        type="button"
                        variant="outline"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    <SampleValues state={g.activeState} />
                    {g.generatedStateCount > 0 && <BulkSceneDeletion g={g} />}
                    {g.generatedStateCount > 0 && <SceneCheck g={g} />}
                  </>
                )}
                {problems.map((problem) => (
                  <p key={problem} className="text-[10px] leading-relaxed text-warning">
                    {problem}
                  </p>
                ))}
              </section>
            </AccordionSection>

            <AccordionSection title="Episodes" summary={g.episodeSummary} sectionId="episodes">
              <div className="px-3 pb-3">
                <TeleoperationReviewPanel
                  cameraPreviewHost={episodeCameraHost}
                  mergeableVersions={mergeableVersions}
                  statsGraphsHost={episodeStatsHost}
                />
              </div>
            </AccordionSection>
          </>
        )}
      </PanelBody>

      <DeleteDialog
        open={g.deleteStateDialogOpen}
        itemName={g.deleteStateTarget?.label ?? 'generated scene'}
        itemType="generated scene"
        busy={g.busy}
        onCancel={g.cancelDeleteState}
        onConfirm={() => void g.removeGeneratedScene()}
      />
      <DeleteDialog
        open={g.bulkDeleteTarget !== null}
        itemName={
          g.bulkDeleteTarget === 'all'
            ? `all ${g.generatedStateCount} generated scenes`
            : `${g.selectedStateIds.length} selected generated scene${g.selectedStateIds.length === 1 ? '' : 's'}`
        }
        itemType="generated scenes"
        busy={g.busy}
        onCancel={g.cancelBulkDelete}
        onConfirm={() => void g.removeGeneratedScenes()}
      />
    </Panel>
  );
}

/** Multi-select and Clear all for generated scenes; the original scene is never listed. */
function BulkSceneDeletion({ g }: { g: ReturnType<typeof useGenerationPanelState> }) {
  const disabled = g.isRecording || g.busy;
  const generated = g.sceneStates.filter((state) => state.index > 0);
  const allSelected = generated.length > 0 && g.selectedStateIds.length === generated.length;
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5">
        <Button
          aria-label="Select generated scenes"
          aria-pressed={g.bulkSelecting}
          className={cn(SMALL_BUTTON_CLASS, 'w-full')}
          disabled={disabled}
          onClick={g.toggleBulkSelection}
          size="sm"
          type="button"
          variant="outline"
        >
          {g.bulkSelecting ? <X /> : <SquareCheck />}
          {g.bulkSelecting ? 'Cancel selection' : 'Select'}
        </Button>
        <Button
          aria-label="Clear all generated scenes"
          className={cn(SMALL_BUTTON_CLASS, 'w-full')}
          disabled={disabled}
          onClick={() => g.beginBulkDelete('all')}
          size="sm"
          title="Delete every generated scene; the original scene is kept"
          type="button"
          variant="outline"
        >
          <Trash2 />
          Clear all generated
        </Button>
      </div>
      {g.bulkSelecting && (
        <fieldset
          aria-label="Generated scenes to delete"
          className="space-y-1 rounded border border-border p-1.5"
        >
          <label className="flex items-center gap-1.5 text-[10px] font-medium">
            <input
              aria-label="Select all generated scenes"
              checked={allSelected}
              disabled={disabled}
              onChange={(event) => g.selectAllGeneratedScenes(event.target.checked)}
              type="checkbox"
            />
            Select all
          </label>
          <div className="max-h-40 space-y-0.5 overflow-y-auto">
            {generated.map((state) => (
              <label key={state.stateId} className="flex items-center gap-1.5 text-[10px]">
                <input
                  checked={g.selectedStateIds.includes(state.stateId)}
                  disabled={disabled}
                  onChange={() => g.toggleStateSelected(state.stateId)}
                  type="checkbox"
                />
                {state.label}
              </label>
            ))}
          </div>
          <Button
            aria-label="Delete selected generated scenes"
            className={SMALL_BUTTON_CLASS}
            disabled={disabled || g.selectedStateIds.length === 0}
            onClick={() => g.beginBulkDelete('selected')}
            size="sm"
            type="button"
            variant="danger"
          >
            <Trash2 />
            Delete selected ({g.selectedStateIds.length})
          </Button>
        </fieldset>
      )}
    </div>
  );
}

type Driver = 'browser' | 'external';

/**
 * Runs the SO-101 pick-and-place checks (overlap, reach, grasp, container) in the worker's
 * separate check process with a per-scene time budget; Stop keeps the results so far. Sits beside
 * the generated-scene picker.
 */
function CheckScenesButton({ g }: { g: ReturnType<typeof useGenerationPanelState> }) {
  const progress = g.checkProgress;
  return g.checkingScenes ? (
    <Button
      aria-label="Stop checking scenes"
      className={SMALL_BUTTON_CLASS}
      disabled={g.stoppingCheck}
      onClick={() => void g.stopCheckingScenes()}
      size="sm"
      title="Stop the check; scenes checked so far keep their results"
      type="button"
      variant="outline"
    >
      <LoaderCircle className="animate-spin" />
      {g.stoppingCheck ? 'Stopping' : 'Stop'}
      {progress ? ` ${progress.checked}/${progress.total}` : ''}
    </Button>
  ) : (
    <Button
      aria-label="Check generated scenes"
      className="size-7"
      disabled={!g.canCheckScenes}
      onClick={() => void g.checkScenes()}
      size="icon"
      title="Check every generated scene for overlaps, reach, grasp, and the container"
      type="button"
      variant="outline"
    >
      <ListChecks />
    </Button>
  );
}

/** Failing-scene actions and the results of the scene check. */
function SceneCheck({ g }: { g: ReturnType<typeof useGenerationPanelState> }) {
  const failing = g.sceneChecks.filter((check) => !check.ok);
  return (
    <div className="space-y-1.5">
      {g.failingStateIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <Button
            aria-label="Select failing scenes"
            className={SMALL_BUTTON_CLASS}
            disabled={g.busy || g.isRecording}
            onClick={g.selectFailingScenes}
            size="sm"
            type="button"
            variant="outline"
          >
            Select failing
          </Button>
          <Button
            aria-label="Replace failing scenes"
            className={SMALL_BUTTON_CLASS}
            disabled={!g.canGenerate || g.checkingScenes}
            onClick={() => void g.replaceFailingScenes()}
            size="sm"
            title="Delete the failing scenes and generate the same number with the current settings"
            type="button"
            variant="outline"
          >
            <RotateCcw />
            Replace failing ({g.failingStateIds.length})
          </Button>
        </div>
      )}
      {failing.length > 0 && (
        <ul
          aria-label="Scene check results"
          className="max-h-32 space-y-0.5 overflow-y-auto text-[10px]"
        >
          {failing.map((check) => (
            <li
              key={check.stateId}
              className={check.level === 'warning' ? 'text-warning' : 'text-danger'}
              title={check.hint ?? undefined}
            >
              {check.label}: {check.message ?? check.reason ?? 'Failed.'}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const DRIVER_KEY = 'simulation:driver-external';
const DRIVER_HINTS: Record<Driver, string> = {
  browser: 'Play the scene here with the actuator sliders.',
  external: 'A Python app, or policy drives a native worker.',
};
const VIRTUAL_DEVICE_IDS = ['virtual-robot', 'virtual-cameras'] as const;

/** Who drives the robot: browser playback, or an external app with the virtual devices. */
function DriverSection({
  sceneXml,
  streamActive,
  streamConnected,
}: {
  sceneXml: string;
  streamActive: boolean;
  streamConnected: boolean;
}) {
  const storedExternal = useEditorStore((state) => state.expanded[DRIVER_KEY] ?? false);
  const setExpanded = useEditorStore((state) => state.setExpanded);
  const driver: Driver = storedExternal || streamActive ? 'external' : 'browser';
  useEffect(() => {
    if (streamActive && !storedExternal) setExpanded([DRIVER_KEY], true);
  }, [streamActive, setExpanded, storedExternal]);
  const virtualRobots = useMemo(
    () => virtualRobotCapabilities(sceneXml).filter((robot) => robot.adapter === 'so101'),
    [sceneXml],
  );

  return (
    <SharedAccordionSection
      group="generate"
      ids={GENERATE_SECTION_IDS}
      sectionId="driver"
      title="Driver"
      aside={
        <DriverToggle
          driver={driver}
          onChange={(next) => setExpanded([DRIVER_KEY], next === 'external')}
        />
      }
    >
      <p className="px-3 pb-2 text-[10px] leading-relaxed text-muted">{DRIVER_HINTS[driver]}</p>
      {driver === 'browser' ? (
        <SimulationPanel />
      ) : (
        <VirtualSo101Provider streaming={streamConnected} robots={virtualRobots}>
          {virtualRobots.length > 0 && (
            <DriverAccordionSection
              title="Virtual robot"
              sectionId="virtual-robot"
              badge={<VirtualRobotBadge />}
            >
              <VirtualRobotPanel />
            </DriverAccordionSection>
          )}
          <DriverAccordionSection
            title="Virtual cameras"
            sectionId="virtual-cameras"
            badge={<VirtualCamerasBadge />}
          >
            <VirtualCamerasPanel />
          </DriverAccordionSection>
        </VirtualSo101Provider>
      )}
    </SharedAccordionSection>
  );
}

function DriverToggle({ driver, onChange }: { driver: Driver; onChange: (next: Driver) => void }) {
  const options: { value: Driver; label: string }[] = [
    { value: 'browser', label: 'Browser' },
    { value: 'external', label: 'External app' },
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Driver"
      className="flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-raised p-0.5"
    >
      {options.map((option) => (
        <Button
          key={option.value}
          role="radio"
          aria-checked={driver === option.value}
          size="sm"
          type="button"
          variant={driver === option.value ? 'outline' : 'ghost'}
          onClick={() => onChange(option.value)}
          className={cn('h-6 px-2 text-[11px]', driver === option.value && 'text-accent')}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

function DriverAccordionSection({
  title,
  sectionId,
  badge,
  children,
}: {
  title: string;
  sectionId: (typeof VIRTUAL_DEVICE_IDS)[number];
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SharedAccordionSection
      group="simulation"
      ids={VIRTUAL_DEVICE_IDS}
      sectionId={sectionId}
      title={title}
      aside={badge}
    >
      {children}
    </SharedAccordionSection>
  );
}

/** The sampled object offset, robot pose, and model rules of the selected generated scene. */
function SampleValues({
  state,
}: {
  state: ReturnType<typeof useGenerationPanelState>['activeState'];
}) {
  const [open, setOpen] = useState(false);
  if (!state) return null;
  const source = state.sourceRandomization;
  const robot = state.robotRandomization;
  return (
    <div className="space-y-1.5">
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-1 text-[10px] text-muted hover:text-foreground"
        onClick={() => setOpen((current) => !current)}
      >
        <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} />
        Sample values
      </button>
      {open && (
        <>
          {source && (
            <dl className="grid grid-cols-3 gap-2 text-[9px] text-muted">
              {(
                [
                  ['X', 'cm'],
                  ['Y', 'cm'],
                  ['Yaw', 'deg'],
                ] as const
              ).map(([label, unit], index) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="text-foreground">
                    {source.values[index]?.toFixed(2)} {unit}
                  </dd>
                </div>
              ))}
              {source.tiltDegrees && (
                <div className="col-span-3" aria-label="Tilt">
                  <dt className="inline">Roll / pitch </dt>
                  <dd className="inline text-foreground">
                    {source.tiltDegrees[0].toFixed(1)} / {source.tiltDegrees[1].toFixed(1)} deg
                  </dd>
                </div>
              )}
            </dl>
          )}
          {(state.objectRandomization?.length ?? 0) > 0 && (
            <dl aria-label="Other object poses" className="space-y-0.5 text-[9px] text-muted">
              {state.objectRandomization?.map((sample) => (
                <div key={sample.target} className="flex justify-between gap-2">
                  <dt className="truncate">{sample.target}</dt>
                  <dd className="shrink-0 tabular-nums text-foreground">
                    {sample.values[0]?.toFixed(2)}, {sample.values[1]?.toFixed(2)} cm ·{' '}
                    {sample.values[2]?.toFixed(1)} deg
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {robot?.names && (
            <dl
              aria-label="Robot start pose"
              className="grid grid-cols-3 gap-2 text-[9px] text-muted"
            >
              {robot.names.map((name, index) => (
                <div key={name} className="min-w-0">
                  <dt className="truncate">{name}</dt>
                  <dd className="text-foreground">{robot.values[index]?.toFixed(1)} deg</dd>
                </div>
              ))}
            </dl>
          )}
          <ModelSampleList samples={state.modelRandomization ?? []} />
        </>
      )}
    </div>
  );
}

/**
 * Other objects randomized with the main one. Each scatters in the main zone (placed apart, no
 * overlaps) or, with "Main zone" off, gets its own zone in the viewport.
 */
function ExtraObjectList({ g }: { g: ReturnType<typeof useGenerationPanelState> }) {
  const locked = g.isRecording || g.busy;
  return (
    <div aria-label="Other randomized objects" className="space-y-1">
      {g.extraObjects.map((object, index) => {
        const zone = zoneFromRanges(object.xRange, object.yRange);
        return (
          <div
            key={object.body}
            aria-label={`Randomized ${object.body}`}
            className="flex items-center gap-2 border border-border px-2 py-1 text-[10px]"
          >
            <span
              aria-hidden
              className="size-2.5 shrink-0 border"
              style={{ borderColor: zoneColor(index + 1), background: `${zoneColor(index + 1)}55` }}
            />
            <span className="min-w-0 flex-1 truncate text-foreground" title={object.body}>
              {object.body}
              {!object.shareZone && (
                <span className="text-muted"> · {zone ? zoneSizeLabel(zone) : 'incomplete'}</span>
              )}
            </span>
            <span className="text-muted">Main zone</span>
            <ToggleSwitch
              checked={object.shareZone}
              disabled={locked}
              label={`${object.body} shares the main zone`}
              title="On: scatter in the main zone. Off: give it its own zone."
              onToggle={() => g.updateExtraObject(object.body, { shareZone: !object.shareZone })}
            />
            <Button
              aria-label={`Stop randomizing ${object.body}`}
              className="size-6"
              disabled={locked}
              onClick={() => g.removeExtraObject(object.body)}
              size="icon"
              title="Remove"
              variant="ghost"
            >
              <X />
            </Button>
          </div>
        );
      })}
      {g.addableSourceBodies.length > 0 && g.extraObjects.length < MAX_EXTRA_OBJECTS && (
        <select
          aria-label="Add object to randomize"
          className={cn(SELECT_CLASS, 'w-full text-muted')}
          disabled={locked}
          value=""
          onChange={(event) => {
            if (event.target.value) g.addExtraObject(event.target.value);
          }}
        >
          <option value="">+ Randomize another object</option>
          {g.addableSourceBodies.map((source) => (
            <option key={source.body} value={source.body}>
              {source.body}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** One line about the start zone drawn in the viewport, with how to edit it. */
function ZoneSummary({
  xRange,
  yRange,
  yawRange,
  locked,
}: {
  xRange: Parameters<typeof zoneFromRanges>[0];
  yRange: Parameters<typeof zoneFromRanges>[1];
  yawRange: Parameters<typeof yawFromRange>[0];
  locked: boolean;
}) {
  const zone = zoneFromRanges(xRange, yRange);
  const yaw = yawFromRange(yawRange);
  const yawText =
    yaw && yaw.maxRad > yaw.minRad ? ` · yaw ${yawRange.min}° to ${yawRange.max}°` : '';
  return (
    <div
      aria-label="Randomization zone"
      className="flex items-center gap-2 border border-info/40 bg-info/5 px-2 py-1.5 text-[10px]"
    >
      <span aria-hidden className="size-2.5 shrink-0 border border-info bg-info/30" />
      <span className="text-foreground">
        {zone ? `Zone ${zoneSizeLabel(zone)}${yawText}` : 'Zone incomplete'}
      </span>
      <span className="ml-auto text-muted">
        {locked ? 'Locked while recording' : 'Drag it in the viewport'}
      </span>
    </div>
  );
}
