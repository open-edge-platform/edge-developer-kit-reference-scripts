// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useState } from "react"

/** Subjects from config/subjects.yml; `loaded` is false until the first response arrives. */
export function useSubjects() {
  const [subjects, setSubjects] = useState<string[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    fetch("/api/subjects")
      .then((r) => r.json())
      .then((data: { subjects?: string[] }) => setSubjects(data.subjects ?? []))
      .catch(() => setSubjects([]))
      .finally(() => setLoaded(true))
  }, [])

  return { subjects, loaded }
}
