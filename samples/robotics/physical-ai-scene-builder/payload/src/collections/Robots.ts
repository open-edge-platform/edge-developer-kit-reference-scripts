// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { CollectionConfig } from 'payload';

import { publicAccess } from '../access';
import { deleteUnusedPrivateAssets, idOf } from './privateAssetCleanup';

export const Robots: CollectionConfig = {
  slug: 'robots',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'manufacturer', 'updatedAt'],
  },
  access: {
    create: publicAccess,
    read: publicAccess,
    update: publicAccess,
    delete: publicAccess,
  },
  hooks: {
    afterDelete: [
      async ({ doc, req }) => {
        // Imported robots own their private meshes; the built-in robots (no project) share theirs.
        // Scenes that already inserted the robot keep the meshes they reference.
        if (idOf(doc.project) === null) return;
        const meshes: unknown[] = Array.isArray(doc.meshes) ? doc.meshes : [];
        const meshIds = meshes.map(idOf).filter((id): id is number => id !== null);
        await deleteUnusedPrivateAssets(meshIds, req);
      },
    ],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      type: 'text',
      unique: true,
      index: true,
    },
    {
      name: 'description',
      type: 'textarea',
    },
    {
      name: 'manufacturer',
      type: 'text',
    },
    {
      name: 'thumbnail',
      type: 'upload',
      relationTo: 'assets',
    },
    {
      name: 'mjcf',
      type: 'code',
      required: true,
      admin: {
        language: 'xml',
      },
    },
    {
      name: 'meshes',
      type: 'relationship',
      relationTo: 'assets',
      hasMany: true,
    },
    {
      name: 'tags',
      type: 'text',
      hasMany: true,
    },
    {
      name: 'project',
      type: 'relationship',
      relationTo: 'projects',
      index: true,
      admin: {
        description: 'Project that owns an imported robot; empty for the built-in robots.',
      },
    },
  ],
};
