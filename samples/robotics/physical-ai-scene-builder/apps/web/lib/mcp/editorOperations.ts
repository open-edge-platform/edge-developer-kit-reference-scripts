// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { SceneGraph, SceneNode } from '@mujoco-studio/types';

import {
  aimCamera,
  deleteNode,
  duplicateNode,
  insertCamera,
  insertContainer,
  insertLight,
  insertMountedCamera,
  insertPrimitiveObject,
  insertTable,
  isSplatBackdropNode,
  quaternionForDirection,
  resizeContainer,
  robotInstancePrefixForNode,
  setNodeAttribute,
} from '../editor/document';
import type { SceneOperation } from './contracts';

/** Size values each primitive shape needs, as MuJoCo reads them. */
const SIZE_COUNTS = { sphere: 1, cylinder: 2, capsule: 2, box: 3, ellipsoid: 3 } as const;

/** Attributes set_attribute may change on each node kind; others fail to compile or do nothing. */
const ATTRIBUTES_BY_KIND: Record<string, readonly string[]> = {
  body: ['pos', 'quat', 'euler'],
  geom: ['pos', 'quat', 'euler', 'size', 'rgba', 'mass', 'friction'],
  camera: ['pos', 'quat', 'euler', 'fovy', 'resolution'],
  light: ['pos', 'dir', 'diffuse', 'specular'],
  site: ['pos', 'quat', 'euler', 'size', 'rgba'],
};

function setCameraResolution(xml: string, name: string, resolution: readonly [number, number]) {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const camera = [...document.getElementsByTagName('camera')].find(
    (element) => element.getAttribute('name') === name,
  );
  if (!camera) return xml;
  camera.setAttribute('resolution', `${resolution[0]} ${resolution[1]}`);
  return new XMLSerializer().serializeToString(document);
}

export function applySceneOperations(
  xml: string,
  graph: SceneGraph,
  operations: readonly SceneOperation[],
): string {
  let candidate = xml;
  for (const operation of operations) {
    let next: string | null = null;
    if (operation.type === 'add_table') {
      next = insertTable(candidate, operation)?.xml ?? null;
    } else if (operation.type === 'add_container') {
      next = insertContainer(candidate, operation)?.xml ?? null;
    } else if (operation.type === 'resize_container') {
      next = resizeContainer(candidate, operation.name, operation);
      if (!next)
        throw new Error(
          `"${operation.name}" is not a container from add_container, or the new size is invalid.`,
        );
    } else if (operation.type === 'add_primitive') {
      const needed = SIZE_COUNTS[operation.shape];
      if (operation.size.length < needed) {
        throw new Error(
          `A ${operation.shape} needs ${needed} size value${needed > 1 ? 's' : ''} (got ${operation.size.length}).`,
        );
      }
      const size = [0, 1, 2].map((axis) => operation.size[axis] ?? 0) as [number, number, number];
      next =
        insertPrimitiveObject(candidate, { ...operation, size, type: operation.shape })?.xml ??
        null;
    } else if (operation.type === 'add_camera') {
      const inserted = insertCamera(candidate, operation);
      next = inserted
        ? setCameraResolution(inserted.xml, inserted.nodeName, operation.resolution)
        : null;
    } else if (operation.type === 'aim_camera') {
      const document = new DOMParser().parseFromString(candidate, 'application/xml');
      const cameras = [...document.getElementsByTagName('camera')].filter(
        (element) => element.getAttribute('name') === operation.camera,
      );
      if (cameras.length !== 1)
        throw new Error(
          `Camera "${operation.camera}" must identify one existing camera. Read get_scene first.`,
        );
      if (cameras[0].parentElement?.tagName !== 'worldbody')
        throw new Error(
          `Camera "${operation.camera}" is mounted on a body; aim_camera moves world cameras only. Edit its pos and quat with set_attribute in the parent body frame.`,
        );
      next = aimCamera(candidate, operation.camera, operation);
    } else if (operation.type === 'add_mounted_camera') {
      const matches = Object.values(graph.nodes).filter(
        (node) => node.kind === 'body' && node.name === operation.parentBody,
      );
      const parent = matches.length === 1 ? matches[0] : undefined;
      if (!parent || parent.kind !== 'body' || parent.mjIndex <= 0 || isSplatBackdropNode(parent)) {
        throw new Error(
          `Camera parent "${operation.parentBody}" must identify one existing, unprotected body. Read get_scene first.`,
        );
      }
      const document = new DOMParser().parseFromString(candidate, 'application/xml');
      const bodies = [...document.getElementsByTagName('body')].filter(
        (element) => element.getAttribute('name') === parent.name,
      );
      if (bodies.length !== 1)
        throw new Error(`Camera parent "${parent.name}" no longer exists uniquely in this batch.`);
      if (operation.target && operation.quaternion) {
        throw new Error('Give target or quaternion for a mounted camera, not both.');
      }
      const rotation =
        operation.quaternion ??
        (operation.target
          ? quaternionForDirection(operation.position, operation.target)
          : ([1, 0, 0, 0] as const));
      const inserted = insertMountedCamera(candidate, { ...operation, parent, rotation });
      next = inserted
        ? setCameraResolution(inserted.xml, inserted.nodeName, operation.resolution)
        : null;
    } else if (operation.type === 'add_light') {
      next = insertLight(candidate, { ...operation, type: operation.lightType })?.xml ?? null;
    } else {
      const matches = Object.values(graph.nodes).filter(
        (node) => node.kind === operation.target.kind && node.name === operation.target.name,
      );
      const node: SceneNode | undefined = matches.length === 1 ? matches[0] : undefined;
      if (!node)
        throw new Error(
          `Target "${operation.target.name}" must identify one existing scene node. Read get_scene after adding nodes.`,
        );
      const document = new DOMParser().parseFromString(candidate, 'application/xml');
      const elements = [...document.getElementsByTagName(node.kind)].filter(
        (element) => element.getAttribute('name') === node.name,
      );
      if (elements.length !== 1)
        throw new Error(`Target "${node.name}" no longer exists uniquely in this batch.`);
      if (node.id === graph.rootId || isSplatBackdropNode(node)) {
        throw new Error(
          'The world and generated splat backdrop are protected. Edit splat calibration in the Splat tab.',
        );
      }
      if (operation.type === 'set_attribute') {
        const allowed = ATTRIBUTES_BY_KIND[node.kind] ?? [];
        if (!allowed.includes(operation.attribute)) {
          throw new Error(
            `A ${node.kind} has no '${operation.attribute}' to set; use one of ${allowed.join(', ')}${node.kind === 'body' ? ' (mass is on its geoms, or use set_object_physics)' : ''}.`,
          );
        }
        next = setNodeAttribute(
          candidate,
          node,
          operation.attribute,
          typeof operation.value === 'number' ? String(operation.value) : operation.value,
        );
      } else {
        if (robotInstancePrefixForNode(candidate, node)) {
          throw new Error('Delete and duplicate robot instances through the editor UI.');
        }
        next =
          operation.type === 'delete_node'
            ? deleteNode(candidate, node)
            : duplicateNode(candidate, node, operation.offset);
      }
    }
    if (!next)
      throw new Error(`Could not apply ${operation.type}. Check the target, sizes, and values.`);
    candidate = next;
  }
  return candidate;
}
