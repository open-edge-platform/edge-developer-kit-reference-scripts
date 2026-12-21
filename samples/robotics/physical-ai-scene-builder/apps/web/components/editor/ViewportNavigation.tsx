// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

'use client';

import { usePhysics } from '@mujoco-studio/mujoco';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { ViewportCameraPose } from '@/lib/editor/runtimeTransforms';
import { isNearPole, viewCubeSnapPosition, type Vec3 } from '@/lib/editor/viewCubeSnap';
import { focusBoundsForSelection } from '@/lib/editor/viewportGeometry';
import type { FocusRequest, OrbitControlsLike } from '@/lib/editor/viewportTypes';

export function CameraPoseTracker({
  cameraPoseRef,
}: {
  cameraPoseRef: React.MutableRefObject<ViewportCameraPose | null>;
}) {
  const { camera, controls } = useThree();
  const fallbackTarget = useMemo(() => new THREE.Vector3(0, 0.35, 0), []);

  useFrame(() => {
    const perspectiveCamera = camera as THREE.PerspectiveCamera;
    const orbitControls = controls as unknown as { target?: THREE.Vector3 } | null;
    const target = orbitControls?.target ?? fallbackTarget;
    cameraPoseRef.current = {
      position: [
        perspectiveCamera.position.x,
        perspectiveCamera.position.y,
        perspectiveCamera.position.z,
      ],
      target: [target.x, target.y, target.z],
      fovy: perspectiveCamera.fov,
    };
  });

  return null;
}

export function ViewportNavigation({
  focusRequestRef,
}: {
  focusRequestRef: React.MutableRefObject<FocusRequest | null>;
}) {
  const { camera, controls, scene } = useThree();
  const { graph } = usePhysics();

  useFrame(() => {
    const request = focusRequestRef.current;
    if (!request) return;
    if (!graph || !controls || !(camera instanceof THREE.PerspectiveCamera)) return;

    const bounds = focusBoundsForSelection(scene, graph, request.ids);
    focusRequestRef.current = null;
    if (!bounds) return;

    const orbitControls = controls as unknown as OrbitControlsLike;
    if (!orbitControls.target || typeof orbitControls.update !== 'function') return;

    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.5, 0.08);
    const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov) * 0.5;
    const aspect = Math.max(camera.aspect, 0.1);
    const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * aspect);
    const limitingHalfFov = Math.max(Math.min(verticalHalfFov, horizontalHalfFov), 0.05);
    const distance = Math.max((radius / Math.sin(limitingHalfFov)) * 1.25, radius * 2, 0.35);
    const direction = camera.position.clone().sub(orbitControls.target);
    if (direction.lengthSq() < 1e-6) direction.set(1, 1, 1);
    direction.normalize();

    orbitControls.target.copy(center);
    camera.position.copy(center).addScaledVector(direction, distance);
    orbitControls.update();
  });

  return null;
}

/**
 * Turntable orbiting degenerates within ~5° of Top/Bottom (horizontal drag only rolls the view), so
 * left-drags that start there orbit around the camera's own screen axes instead. OrbitControls is
 * bypassed for that drag and takes over again once the camera has left the pole zone.
 */
export function PoleOrbit() {
  const { camera, controls, gl, invalidate } = useThree();

  useEffect(() => {
    const element = gl.domElement;
    const orbitControls = controls as unknown as (OrbitControlsLike & { enabled?: boolean }) | null;
    if (!orbitControls?.target || !(camera instanceof THREE.PerspectiveCamera)) return;

    const right = new THREE.Vector3();
    const screenUp = new THREE.Vector3();
    const offset = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    let drag: { pointerId: number; x: number; y: number } | null = null;

    const offsetFromTarget = () => offset.copy(camera.position).sub(orbitControls.target);

    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const speed = (2 * Math.PI) / Math.max(element.clientHeight, 1);
      const yaw = -(event.clientX - drag.x) * speed;
      const pitch = -(event.clientY - drag.y) * speed;
      drag.x = event.clientX;
      drag.y = event.clientY;

      camera.updateMatrixWorld();
      right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      screenUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      rotation.setFromAxisAngle(screenUp, yaw).premultiply(
        new THREE.Quaternion().setFromAxisAngle(right, pitch),
      );
      const next = offsetFromTarget().applyQuaternion(rotation);
      camera.up.copy(screenUp).applyQuaternion(rotation);
      camera.position.copy(orbitControls.target).add(next);
      camera.lookAt(orbitControls.target);
      invalidate();
    };

    const onEnd = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      drag = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      const { x, y, z } = offsetFromTarget();
      if (!isNearPole([x, y, z])) {
        camera.up.set(0, 1, 0);
        camera.lookAt(orbitControls.target);
        orbitControls.update();
      }
      invalidate();
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || drag || orbitControls.enabled === false) return;
      const { x, y, z } = offsetFromTarget();
      if (!isNearPole([x, y, z])) return;
      // Block OrbitControls' own listener on the same element.
      event.stopImmediatePropagation();
      camera.updateMatrixWorld();
      camera.up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    };

    element.addEventListener('pointerdown', onDown, true);
    return () => {
      element.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [camera, controls, gl, invalidate]);

  return null;
}

const SNAP_DURATION_SECONDS = 0.3;

/**
 * Animates the main camera to a view-cube direction around the current orbit target, keeping the
 * distance and OrbitControls' world-up so the first drag after a snap does not jump or roll.
 */
export function ViewCubeSnapper({
  snapRequestRef,
}: {
  snapRequestRef: React.MutableRefObject<Vec3 | null>;
}) {
  const { camera, controls, invalidate } = useThree();
  const animation = useRef<{
    from: THREE.Vector3;
    rotation: THREE.Quaternion;
    radius: number;
    to: THREE.Vector3;
    elapsed: number;
  } | null>(null);

  useFrame((_, delta) => {
    const orbitControls = controls as unknown as OrbitControlsLike | null;
    if (!orbitControls?.target || typeof orbitControls.update !== 'function') return;
    const request = snapRequestRef.current;
    if (request) {
      snapRequestRef.current = null;
      const target = orbitControls.target;
      const radius = camera.position.distanceTo(target);
      const end = viewCubeSnapPosition(request, [target.x, target.y, target.z], radius);
      const from = camera.position.clone().sub(target).normalize();
      const to = new THREE.Vector3(...end).sub(target).normalize();
      animation.current = {
        from,
        to,
        radius,
        rotation: new THREE.Quaternion().setFromUnitVectors(from, to),
        elapsed: 0,
      };
    }
    const active = animation.current;
    if (!active) return;
    active.elapsed += delta;
    const t = Math.min(active.elapsed / SNAP_DURATION_SECONDS, 1);
    const eased = 1 - (1 - t) ** 3;
    const step = new THREE.Quaternion().slerp(active.rotation, eased);
    const offset = t >= 1 ? active.to.clone() : active.from.clone().applyQuaternion(step);
    camera.up.set(0, 1, 0);
    camera.position.copy(orbitControls.target).addScaledVector(offset, active.radius);
    orbitControls.update();
    if (t >= 1) animation.current = null;
    invalidate();
  });

  return null;
}
