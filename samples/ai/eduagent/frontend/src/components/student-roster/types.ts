// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export interface RosterFilters {
  gender: string
  attendance: string
  behavior: string
  level: string
}

export const EMPTY_FILTERS: RosterFilters = {
  gender: "",
  attendance: "",
  behavior: "",
  level: "",
}
