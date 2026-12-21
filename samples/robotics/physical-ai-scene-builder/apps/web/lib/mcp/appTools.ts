// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { z } from 'zod';

import { DEFAULT_SCENE } from '@mujoco-studio/scene';

import {
  connectedEditors,
  editorScene,
  mcpEnabled,
  openSceneIds,
  requestNavigation,
  MCP_APP_SESSION,
} from './bridge';
import type {
  createProjectInputSchema,
  createSceneInputSchema,
  deleteProjectInputSchema,
  deleteSceneInputSchema,
  duplicateSceneInputSchema,
  listProjectsInputSchema,
  listScenesInputSchema,
  listTemplatesInputSchema,
  saveAsTemplateInputSchema,
  updateProjectInputSchema,
} from './contracts';

/** How long open_scene waits for the browser to open the scene and connect its editor. */
const OPEN_SCENE_TIMEOUT = 30_000;
const LIST_LIMIT = 100;

async function payload() {
  // Loaded on first use so modules that only relay editor commands do not start Payload.
  const [{ getPayload }, { default: config }] = await Promise.all([
    import('payload'),
    import('@payload-config'),
  ]);
  return getPayload({ config });
}

function idOf(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'number')
    return value.id;
  return null;
}

export function sceneUrl(projectId: number, sceneId: number) {
  return `/projects/${projectId}/scenes/${sceneId}`;
}

/** What the user has open: whether MCP is on, connected editors, and the active scene. */
export function appStatus() {
  const editors = connectedEditors();
  return {
    mcpEnabled: mcpEnabled(),
    activeScene: editors.find((editor) => editor.active)?.scene ?? null,
    editors,
    hint: editors.length
      ? 'Scene tools act on the active editor. Use open_scene to switch scenes.'
      : 'No scene editor is open. Use list_projects and list_scenes, then open_scene or create_scene.',
  };
}

export async function listProjects({ search }: z.infer<typeof listProjectsInputSchema>) {
  const result = await (
    await payload()
  ).find({
    collection: 'projects',
    depth: 0,
    limit: LIST_LIMIT,
    sort: '-updatedAt',
    ...(search ? { where: { name: { like: search } } } : {}),
  });
  return {
    projects: result.docs.map((project) => ({
      id: project.id,
      name: project.name,
      description: project.description ?? '',
      updatedAt: project.updatedAt,
    })),
    total: result.totalDocs,
  };
}

export async function createProject({
  name,
  description,
}: z.infer<typeof createProjectInputSchema>) {
  const project = await (
    await payload()
  ).create({
    collection: 'projects',
    data: { name, ...(description ? { description } : {}) },
  });
  return { id: project.id, name: project.name, description: project.description ?? '' };
}

async function requireProject(projectId: number) {
  const client = await payload();
  const project = await client
    .findByID({ collection: 'projects', id: projectId, depth: 0 })
    .catch(() => null);
  if (!project) throw new Error(`Project ${projectId} does not exist. Call list_projects.`);
  return project;
}

export async function listScenes({ projectId, search }: z.infer<typeof listScenesInputSchema>) {
  await requireProject(projectId);
  const result = await (
    await payload()
  ).find({
    collection: 'scenes',
    depth: 0,
    limit: LIST_LIMIT,
    sort: '-updatedAt',
    where: {
      and: [
        { project: { equals: projectId } },
        { isTemplate: { not_equals: true } },
        ...(search ? [{ name: { like: search } }] : []),
      ],
    },
  });
  return {
    projectId,
    scenes: result.docs.map((scene) => ({
      id: scene.id,
      name: scene.name,
      updatedAt: scene.updatedAt,
    })),
    total: result.totalDocs,
  };
}

async function waitForEditor(sceneId: number, signal?: AbortSignal) {
  const deadline = Date.now() + OPEN_SCENE_TIMEOUT;
  while (Date.now() < deadline && !signal?.aborted) {
    if (editorScene(MCP_APP_SESSION)?.sceneId === sceneId) return true;
    await new Promise((resolve) => setTimeout(() => resolve(undefined), 250));
  }
  return false;
}

/** Opens a saved scene in the user's most recently used app tab and waits for its editor. */
export async function openScene(sceneId: number, signal?: AbortSignal) {
  const client = await payload();
  const scene = await client
    .findByID({ collection: 'scenes', id: sceneId, depth: 0 })
    .catch(() => null);
  const projectId = idOf(scene?.project);
  if (!scene || scene.isTemplate || projectId === null)
    throw new Error(`Scene ${sceneId} does not exist in a project. Call list_scenes.`);
  if (editorScene(MCP_APP_SESSION)?.sceneId === sceneId)
    return { opened: true, projectId, sceneId, name: scene.name };
  if (!requestNavigation(sceneUrl(projectId, sceneId)))
    throw new Error(
      'No app tab is open in a browser. Ask the user to open Scene Builder and keep it open.',
    );
  if (await waitForEditor(sceneId, signal))
    return { opened: true, projectId, sceneId, name: scene.name };
  return {
    opened: false,
    projectId,
    sceneId,
    name: scene.name,
    message:
      'The browser has not opened the scene yet. Call get_app_status shortly; if the scene editor has unsaved changes the user must leave it first.',
  };
}

export async function createScene(
  { projectId, name, templateId, open }: z.infer<typeof createSceneInputSchema>,
  signal?: AbortSignal,
) {
  await requireProject(projectId);
  const content = templateId
    ? sceneContent(await requireScene(templateId, 'template'))
    : { mjcf: DEFAULT_SCENE.xml };
  const scene = await (
    await payload()
  ).create({
    collection: 'scenes',
    data: { ...content, name, project: projectId, isTemplate: false },
  });
  const created = { id: Number(scene.id), projectId, name: scene.name };
  return open ? { ...created, ...(await openScene(created.id, signal)) } : created;
}

export async function updateProject({
  projectId,
  name,
  description,
}: z.infer<typeof updateProjectInputSchema>) {
  if (name === undefined && description === undefined)
    throw new Error('Give a new name or description.');
  await requireProject(projectId);
  const project = await (
    await payload()
  ).update({
    collection: 'projects',
    id: projectId,
    data: {
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
    },
  });
  return { id: project.id, name: project.name, description: project.description ?? '' };
}

export async function deleteProject({ projectId, name }: z.infer<typeof deleteProjectInputSchema>) {
  const project = await requireProject(projectId);
  if (project.name !== name)
    throw new Error(`Project ${projectId} is named '${project.name}', not '${name}'.`);
  const open = await scenesOpenIn(projectId);
  if (open.length)
    throw new Error(
      `Scenes ${open.join(', ')} of this project are open in the browser. Ask the user to close them first.`,
    );
  // Payload's project hook deletes its scenes, imported robots, and unused private uploads.
  await (await payload()).delete({ collection: 'projects', id: projectId });
  return { deleted: true, projectId, name };
}

async function scenesOpenIn(projectId: number) {
  const ids = openSceneIds();
  if (!ids.length) return [];
  const result = await (
    await payload()
  ).find({
    collection: 'scenes',
    depth: 0,
    limit: ids.length,
    where: { and: [{ id: { in: ids } }, { project: { equals: projectId } }] },
  });
  return result.docs.map((scene) => scene.id);
}

async function requireScene(sceneId: number, kind: 'scene' | 'template') {
  const scene = await (
    await payload()
  )
    .findByID({ collection: 'scenes', id: sceneId, depth: 0 })
    .catch(() => null);
  const isTemplate = scene?.isTemplate === true;
  if (
    !scene ||
    isTemplate !== (kind === 'template') ||
    (!isTemplate && idOf(scene.project) === null)
  )
    throw new Error(
      kind === 'template'
        ? `Template ${sceneId} does not exist. Call list_templates.`
        : `Scene ${sceneId} does not exist in a project. Call list_scenes.`,
    );
  return scene;
}

/** What a copy of a saved scene carries: its MJCF, editor graph (with the backdrop), and uploads. */
function sceneContent(scene: Awaited<ReturnType<typeof requireScene>>) {
  const assets = (scene.assets ?? [])
    .map((asset: unknown) => idOf(asset))
    .filter((id: number | null): id is number => id !== null);
  const thumbnail = idOf(scene.thumbnail);
  return {
    mjcf: scene.mjcf ?? DEFAULT_SCENE.xml,
    graph: scene.graph ?? null,
    assets,
    ...(thumbnail !== null ? { thumbnail } : {}),
  };
}

export async function renameStoredScene(sceneId: number, name: string) {
  await requireScene(sceneId, 'scene');
  const scene = await (
    await payload()
  ).update({ collection: 'scenes', id: sceneId, data: { name } });
  return { id: scene.id, name: scene.name };
}

export async function duplicateScene(
  { sceneId, name, projectId, open }: z.infer<typeof duplicateSceneInputSchema>,
  signal?: AbortSignal,
) {
  const source = await requireScene(sceneId, 'scene');
  const target = projectId ?? (idOf(source.project) as number);
  await requireProject(target);
  const copy = await (
    await payload()
  ).create({
    collection: 'scenes',
    data: {
      ...sceneContent(source),
      name: name ?? `${source.name} copy`,
      project: target,
      isTemplate: false,
    },
  });
  const created = {
    id: Number(copy.id),
    projectId: target,
    name: copy.name,
    note: 'Copied the last saved version; unsaved editor changes are not included.',
  };
  return open ? { ...created, ...(await openScene(created.id, signal)) } : created;
}

export async function deleteScene({ sceneId, name }: z.infer<typeof deleteSceneInputSchema>) {
  const scene = await requireScene(sceneId, 'scene');
  if (scene.name !== name)
    throw new Error(`Scene ${sceneId} is named '${scene.name}', not '${name}'.`);
  if (openSceneIds().includes(sceneId))
    throw new Error('This scene is open in the browser. Ask the user to close it first.');
  // Payload's scene hook removes its runtime data and private uploads no other scene uses.
  await (await payload()).delete({ collection: 'scenes', id: sceneId });
  return { deleted: true, sceneId, name };
}

export async function listTemplates({ search }: z.infer<typeof listTemplatesInputSchema>) {
  const result = await (
    await payload()
  ).find({
    collection: 'scenes',
    depth: 0,
    limit: LIST_LIMIT,
    sort: 'name',
    where: {
      and: [{ isTemplate: { equals: true } }, ...(search ? [{ name: { like: search } }] : [])],
    },
  });
  return {
    templates: result.docs.map((scene) => ({
      id: scene.id,
      name: scene.name,
      updatedAt: scene.updatedAt,
    })),
    total: result.totalDocs,
  };
}

export async function saveAsTemplate({ sceneId, name }: z.infer<typeof saveAsTemplateInputSchema>) {
  const source = await requireScene(sceneId, 'scene');
  const template = await (
    await payload()
  ).create({
    collection: 'scenes',
    data: { ...sceneContent(source), name, project: null, isTemplate: true },
  });
  return {
    templateId: Number(template.id),
    name: template.name,
    note: 'Copied the last saved version; save_scene first to include unsaved editor changes.',
  };
}
