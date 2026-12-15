// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import * as migration_20261214_065815_initial from './20261214_065815_initial';

export const migrations = [
  {
    up: migration_20261214_065815_initial.up,
    down: migration_20261214_065815_initial.down,
    name: '20261214_065815_initial'
  },
];
