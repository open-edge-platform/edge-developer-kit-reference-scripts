// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { usePhysics } from '@mujoco-studio/mujoco';
import { MUJOCO_ROOT_ROTATION_X } from '@mujoco-studio/scene';
import type { CameraNode, SceneGraph } from '@mujoco-studio/types';
import { GeomType } from '@mujoco-studio/types';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Expand, Maximize2, Minimize2, Shrink, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

import { Button, cn } from '@mujoco-studio/ui';
import type { BoxFace } from '@/lib/editor/document';
import {
  geomShading,
  MUJOCO_POINT_LIGHT,
  mujocoSpecularScale,
  sceneSpecularScale,
} from '@/lib/editor/mujocoShading';
import type { SplatCleanup } from '@/lib/editor/splatCleanup';
import { MUJOCO_TO_THREE, rotationFromMatrix, threePosition } from '@/lib/editor/runtimeTransforms';
import { isCameraVisibleGeom } from '@/lib/editor/sceneGraph';
import type { QuaternionTuple, Vec3Tuple } from '@/lib/editor/splatCollision';
import { BLACK } from '@/lib/editor/viewportGeometry';
import { viewportTextures } from '@/lib/editor/viewportTextures';
import type { GeomEntry } from '@/lib/editor/viewportTypes';

import { SplatEnvironment, type SplatEnvironmentStatus } from './SplatEnvironment';
import { AuthoredSceneLighting } from './ViewportLighting';
import { GeomMaterials } from './ViewportMaterials';
import { useSimulationGeomEntries, useSimulationGeomTransforms } from './useSimulationGeoms';

function CameraPreviewGeoms({
  entries,
  graph,
  meshRefs,
  textureUrlsByMaterial,
  textureUrlsByGeom,
  textureFaceByGeom,
  hideGroundPlanes,
  model,
}: {
  entries: GeomEntry[];
  graph: SceneGraph | null;
  /** The compiled model, for each geom's MuJoCo material values. */
  model: Parameters<typeof geomShading>[0] | null;
  meshRefs: React.MutableRefObject<Map<number, THREE.Mesh>>;
  textureUrlsByMaterial: Record<string, string>;
  textureUrlsByGeom: Record<string, string>;
  textureFaceByGeom: Record<string, BoxFace>;
  /** Hide MuJoCo ground planes, which would otherwise cover a ready splat backdrop. */
  hideGroundPlanes: boolean;
}) {
  if (!graph) return null;

  return (
    <group rotation={[MUJOCO_ROOT_ROTATION_X, 0, 0]}>
      {entries.map(({ node, geometry }) => {
        const [r, g, b, a] = node.rgba;
        const textureUrl =
          textureUrlsByGeom[node.id] ??
          (node.materialName ? textureUrlsByMaterial[node.materialName] : null);
        const textureFace = textureFaceByGeom[node.id] ?? null;

        return (
          <mesh
            key={node.id}
            userData={{ nodeId: node.id }}
            visible={
              isCameraVisibleGeom(node) && !(hideGroundPlanes && node.geomType === GeomType.Plane)
            }
            matrixAutoUpdate={false}
            castShadow={node.geomType !== GeomType.Plane}
            receiveShadow
            ref={(mesh) => {
              if (mesh) meshRefs.current.set(node.mjIndex, mesh);
              else meshRefs.current.delete(node.mjIndex);
            }}
          >
            <primitive object={geometry} attach="geometry" />
            <GeomMaterials
              color={new THREE.Color(r, g, b)}
              emissive={BLACK}
              opacity={a}
              side={node.geomType === GeomType.Plane ? THREE.DoubleSide : THREE.FrontSide}
              geomType={node.geomType}
              textureUrl={textureUrl}
              textureFace={textureFace}
              rawTexture
              mujoco={model ? geomShading(model, node.mjIndex) : undefined}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/**
 * MuJoCo's headlight: an ambient term plus a directional light along the camera's view. MuJoCo
 * shades `albedo * (ambient + diffuse * cos)` with no tone mapping, which three.js matches with
 * `flat linear` rendering and intensities scaled by pi (its Lambert BRDF divides by pi).
 */
function MujocoHeadlight() {
  const { getSimulation } = usePhysics();
  const get = useThree((state) => state.get);
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const forward = useRef(new THREE.Vector3());

  useFrame(() => {
    const simulation = getSimulation();
    const ambient = ambientRef.current;
    const light = lightRef.current;
    if (!simulation || !ambient || !light) return;
    const model = simulation.model;
    const headlight = model.vis.headlight;
    const active = headlight.active !== 0;
    const ambientColor = headlight.ambient as ArrayLike<number>;
    const diffuseColor = headlight.diffuse as ArrayLike<number>;
    // MuJoCo adds every light's ambient color to the headlight's. (The WASM build cannot read
    // `light_active`, a bool array; lights are active unless authored otherwise.)
    const ambientRgb = active ? [ambientColor[0], ambientColor[1], ambientColor[2]] : [0, 0, 0];
    const lightAmbient = model.light_ambient as ArrayLike<number>;
    const lightType = model.light_type as ArrayLike<number>;
    for (let index = 0; index < model.nlight; index++) {
      if (lightType[index] === MUJOCO_POINT_LIGHT) continue;
      for (let channel = 0; channel < 3; channel++)
        ambientRgb[channel] += lightAmbient[index * 3 + channel];
    }
    ambient.color.setRGB(ambientRgb[0], ambientRgb[1], ambientRgb[2]);
    ambient.intensity = Math.PI;
    mujocoSpecularScale.value = sceneSpecularScale(model);
    light.color.setRGB(diffuseColor[0], diffuseColor[1], diffuseColor[2]);
    light.intensity = active ? Math.PI : 0;
    const camera = get().camera;
    camera.getWorldDirection(forward.current);
    light.position.copy(camera.position);
    light.target.position.copy(camera.position).add(forward.current);
    light.target.updateMatrixWorld();
  });

  return (
    <>
      <ambientLight ref={ambientRef} />
      <directionalLight ref={lightRef} />
    </>
  );
}

/** What a camera view looks through: an authored scene camera, or a free eye and target. */
export type CameraView =
  | { kind: 'camera'; node: CameraNode }
  | { kind: 'free'; position: Vec3Tuple; target: Vec3Tuple; fovy: number };

/** Scene content shared by the camera preview and camera captures. */
export interface CameraSceneProps {
  textureUrlsByMaterial: Record<string, string>;
  textureUrlsByGeom: Record<string, string>;
  textureFaceByGeom: Record<string, BoxFace>;
  splatSrc?: string | null;
  splatOrigin?: Vec3Tuple | null;
  splatScale?: number;
  splatRotation?: QuaternionTuple;
  splatCleanup?: SplatCleanup;
}

const freeEye = new THREE.Vector3();
const freeTarget = new THREE.Vector3();

function CameraPreviewScene({
  view,
  hideSplat = false,
  onSplatStatus,
  textureUrlsByMaterial,
  textureUrlsByGeom,
  textureFaceByGeom,
  splatSrc,
  splatOrigin,
  splatScale,
  splatRotation,
  splatCleanup,
}: CameraSceneProps & {
  view: CameraView;
  hideSplat?: boolean;
  onSplatStatus?: (status: SplatEnvironmentStatus) => void;
}) {
  const [splatStatus, setSplatStatus] = useState<SplatEnvironmentStatus>('idle');
  const showSplat = Boolean(splatSrc) && !hideSplat;
  const get = useThree((state) => state.get);
  const { entries, getSimulation, graph } = useSimulationGeomEntries();
  const meshRefs = useRef(new Map<number, THREE.Mesh>());

  useSimulationGeomTransforms(meshRefs, null, false);

  useFrame(() => {
    const camera = get().camera;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const simulation = getSimulation();
    if (!simulation) return;

    if (view.kind === 'camera') {
      const index = view.node.mjIndex;
      camera.position.copy(
        threePosition(simulation.cameraPositions, index).applyQuaternion(MUJOCO_TO_THREE),
      );
      camera.quaternion.copy(
        rotationFromMatrix(simulation.cameraRotations, index).premultiply(MUJOCO_TO_THREE),
      );
      camera.fov = view.node.fovy;
    } else {
      // MuJoCo is Z-up; in the rotated three.js frame its +Z is +Y, the default camera up. Looking
      // nearly straight up or down, image up is world +Y instead, as add_camera does.
      const [dx, dy, dz] = view.target.map((value, axis) => value - view.position[axis]);
      const vertical = Math.abs(dz) > 0.98 * Math.hypot(dx, dy, dz);
      camera.position.copy(freeEye.fromArray(view.position).applyQuaternion(MUJOCO_TO_THREE));
      if (vertical) camera.up.set(0, 1, 0).applyQuaternion(MUJOCO_TO_THREE);
      else camera.up.set(0, 1, 0);
      camera.lookAt(freeTarget.fromArray(view.target).applyQuaternion(MUJOCO_TO_THREE));
      camera.fov = view.fovy;
    }
    const clipping = simulation.cameraClipping;
    camera.near = clipping.near;
    camera.far = clipping.far;
    camera.updateProjectionMatrix();
  });

  return (
    <>
      {/* Native renders clear to black and are lit only by the headlight and authored lights. */}
      <color attach="background" args={['#000000']} />
      <MujocoHeadlight />
      <CameraPreviewGeoms
        entries={entries}
        graph={graph}
        meshRefs={meshRefs}
        textureUrlsByMaterial={textureUrlsByMaterial}
        textureUrlsByGeom={textureUrlsByGeom}
        textureFaceByGeom={textureFaceByGeom}
        hideGroundPlanes={showSplat && splatStatus === 'ready'}
        model={
          (getSimulation()?.model as unknown as Parameters<typeof geomShading>[0] | undefined) ??
          null
        }
      />
      {showSplat && splatSrc && (
        <group rotation={[MUJOCO_ROOT_ROTATION_X, 0, 0]}>
          <SplatEnvironment
            src={splatSrc}
            scale={splatScale}
            rotation={splatRotation}
            cleanup={splatCleanup}
            fallbackOrigin={splatOrigin}
            onStatusChange={(status) => {
              setSplatStatus(status);
              onSplatStatus?.(status);
            }}
          />
        </group>
      )}
      <AuthoredSceneLighting showHelpers={false} mujocoParity />
    </>
  );
}

const EDITOR_VIEW = '__editor_view__';

export function CameraPreviewWindow({
  cameraId,
  onClose,
  onCameraChange,
  textureUrlsByMaterial,
  textureUrlsByGeom,
  textureFaceByGeom,
  splatSrc,
  splatOrigin,
  splatScale,
  splatRotation,
  splatCleanup,
}: {
  cameraId: string;
  onClose: () => void;
  /** Switch the preview to another scene camera. */
  onCameraChange?: (cameraId: string) => void;
  textureUrlsByMaterial: Record<string, string>;
  textureUrlsByGeom: Record<string, string>;
  textureFaceByGeom: Record<string, BoxFace>;
  splatSrc?: string | null;
  splatOrigin?: Vec3Tuple | null;
  splatScale?: number;
  splatRotation?: QuaternionTuple;
  splatCleanup?: SplatCleanup;
}) {
  const { graph, getSimulation } = usePhysics();
  const sectionRef = useRef<HTMLElement>(null);
  // Expanded fills the viewport area; the editor camera underneath keeps its orbit pose.
  const [expanded, setExpanded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const sync = () =>
      setFullscreen(
        Boolean(sectionRef.current) && document.fullscreenElement === sectionRef.current,
      );
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    if (!expanded || fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded, fullscreen]);

  const node = graph?.nodes[cameraId];
  if (!node || node.kind !== 'camera') return null;
  const size = getSimulation()?.cameraOutputSize(node.mjIndex) ?? { width: 4, height: 3 };
  const cameras = (graph?.order ?? [])
    .map((id) => graph?.nodes[id])
    .filter((candidate): candidate is CameraNode => candidate?.kind === 'camera');

  const toggleFullscreen = () => {
    const section = sectionRef.current;
    if (!section) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    // Where full screen is refused (iframes, policy), fall back to filling the viewport.
    else section.requestFullscreen().catch(() => setExpanded(true));
  };

  return (
    <section
      ref={sectionRef}
      data-testid="camera-preview-window"
      aria-label={`Camera preview: ${node.name}`}
      className={cn(
        'absolute z-20 flex flex-col border border-border bg-surface shadow-2xl',
        expanded || fullscreen ? 'inset-0' : 'bottom-3 left-3 h-64 w-80 max-w-[calc(100%-1.5rem)]',
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0 px-3 pt-2">
          <select
            aria-label="Previewed camera"
            className="block max-w-full truncate bg-transparent text-xs font-medium text-foreground [&>option]:bg-surface [&>option]:text-foreground"
            value={node.id}
            onChange={(event) => {
              if (event.target.value === EDITOR_VIEW) onClose();
              else onCameraChange?.(event.target.value);
            }}
          >
            <option value={EDITOR_VIEW}>Editor view</option>
            {cameras.map((camera) => (
              <option key={camera.id} value={camera.id}>
                {camera.name}
              </option>
            ))}
          </select>
          <span className="text-[10px] uppercase tracking-[0.12em] text-muted">Camera preview</span>
        </div>
        <div className="mr-2 mt-1 flex shrink-0 gap-1">
          {!fullscreen && (
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setExpanded((value) => !value)}
              title={expanded ? 'Shrink camera preview' : 'Expand camera preview to the viewport'}
              aria-label={expanded ? 'Shrink camera preview' : 'Expand camera preview'}
              aria-pressed={expanded}
            >
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            onClick={toggleFullscreen}
            title={fullscreen ? 'Exit full screen' : 'Full screen'}
            aria-label={
              fullscreen ? 'Exit full screen camera preview' : 'Full screen camera preview'
            }
            aria-pressed={fullscreen}
          >
            {fullscreen ? <Shrink /> : <Expand />}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onClose}
            title="Close camera preview"
            aria-label="Close camera preview"
          >
            <X />
          </Button>
        </div>
      </div>
      <div
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden border-t border-border bg-[#111821] [container-type:size]"
        title={`${size.width} x ${size.height}, as recorded`}
      >
        {/* Same shape as the recorded image, so the preview shows exactly what is captured. */}
        <div
          data-testid="camera-preview-canvas"
          className="relative"
          style={{
            aspectRatio: `${size.width} / ${size.height}`,
            width: `min(100cqw, 100cqh * ${size.width / size.height})`,
          }}
          role="img"
          aria-label={`${node.name} camera preview`}
        >
          <Canvas
            className="size-full"
            dpr={[1, 2]}
            flat
            linear
            shadows
            camera={{ position: [0, 0, 1], fov: 45, near: 0.01, far: 50 }}
          >
            <CameraPreviewScene
              view={{ kind: 'camera', node }}
              textureUrlsByMaterial={textureUrlsByMaterial}
              textureUrlsByGeom={textureUrlsByGeom}
              textureFaceByGeom={textureFaceByGeom}
              splatSrc={splatSrc}
              splatOrigin={splatOrigin}
              splatScale={splatScale}
              splatRotation={splatRotation}
              splatCleanup={splatCleanup}
            />
          </Canvas>
        </div>
      </div>
    </section>
  );
}

export interface CameraCaptureRequest {
  id: string;
  view: CameraView;
  width: number;
  height: number;
  hideSplat: boolean;
}

export type CameraCaptureResult =
  { dataUrl: string; splat: 'none' | 'hidden' | 'shown' | 'failed' } | { error: string };

/** Frames to keep drawing after the splat loads: Spark sorts it in a worker before it shows. */
const SPLAT_DRAW_FRAMES = 30;

/** Renders frames until textures and the splat have settled, then reads the canvas once. */
function CaptureWhenReady({
  waitForSplat,
  withSplat,
  onCapture,
}: {
  waitForSplat: boolean;
  withSplat: boolean;
  onCapture: (dataUrl: string) => void;
}) {
  const gl = useThree((state) => state.gl);
  const waitRef = useRef(waitForSplat);
  const withSplatRef = useRef(withSplat);
  const onCaptureRef = useRef(onCapture);
  const progress = useRef({
    frames: 0,
    settledAt: -1,
    splatAt: -1,
    requested: false,
    done: false,
  });
  useEffect(() => {
    waitRef.current = waitForSplat;
    withSplatRef.current = withSplat;
    onCaptureRef.current = onCapture;
  }, [waitForSplat, withSplat, onCapture]);

  useFrame(() => {
    const state = progress.current;
    state.frames += 1;
    // Materials acquire their textures once mounted, so start waiting after a few frames.
    if (state.frames === 3 && !state.requested) {
      state.requested = true;
      viewportTextures.settled().then(() => {
        state.settledAt = state.frames;
      });
    }
    if (state.done || state.settledAt < 0 || waitRef.current) return;
    if (withSplatRef.current && state.splatAt < 0) state.splatAt = state.frames;
    // A few more frames let loaded textures and the splat reach the drawing buffer.
    if (state.frames < state.settledAt + 4) return;
    if (state.splatAt >= 0 && state.frames < state.splatAt + SPLAT_DRAW_FRAMES) return;
    state.done = true;
    // useFrame runs before this frame renders; preserveDrawingBuffer keeps the previous one.
    onCaptureRef.current(gl.domElement.toDataURL('image/png'));
  });
  return null;
}

/**
 * An off-screen camera render for agents (MCP `render_camera`): the camera preview's scene and
 * MuJoCo-parity shading at an exact pixel size, so the image matches native recordings.
 */
function CameraCaptureJob({
  request,
  onDone,
  ...scene
}: CameraSceneProps & {
  request: CameraCaptureRequest;
  onDone: (id: string, result: CameraCaptureResult) => void;
}) {
  const [splatStatus, setSplatStatus] = useState<SplatEnvironmentStatus>('idle');
  const wantsSplat = Boolean(scene.splatSrc) && !request.hideSplat;
  const splatSettled = splatStatus === 'ready' || splatStatus === 'error';
  const splat = !scene.splatSrc
    ? 'none'
    : request.hideSplat
      ? 'hidden'
      : splatStatus === 'error'
        ? 'failed'
        : 'shown';

  return (
    <>
      <CameraPreviewScene
        {...scene}
        view={request.view}
        hideSplat={request.hideSplat}
        onSplatStatus={setSplatStatus}
      />
      <CaptureWhenReady
        waitForSplat={wantsSplat && !splatSettled}
        withSplat={wantsSplat && splatStatus === 'ready'}
        onCapture={(dataUrl) => onDone(request.id, { dataUrl, splat })}
      />
    </>
  );
}

export function CameraCapture({
  request,
  ...props
}: CameraSceneProps & {
  request: CameraCaptureRequest | null;
  onDone: (id: string, result: CameraCaptureResult) => void;
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed top-0"
      style={{ left: -10_000, width: request?.width ?? 1, height: request?.height ?? 1 }}
    >
      <Canvas
        className="size-full"
        dpr={1}
        flat
        linear
        shadows
        frameloop={request ? 'always' : 'never'}
        gl={{ preserveDrawingBuffer: true, antialias: true }}
        camera={{ position: [0, 0, 1], fov: 45, near: 0.01, far: 50 }}
      >
        {request && <CameraCaptureJob key={request.id} request={request} {...props} />}
      </Canvas>
    </div>
  );
}
