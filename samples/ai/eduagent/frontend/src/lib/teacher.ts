// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { writePref } from "./clientPrefs"

const TEACHER_KEY = "eduagent-teacher-name"

export function getTeacherName(): string {
  try {
    return localStorage.getItem(TEACHER_KEY) ?? ""
  } catch {
    return ""
  }
}

export function setTeacherName(name: string) {
  writePref(TEACHER_KEY, name)
}
