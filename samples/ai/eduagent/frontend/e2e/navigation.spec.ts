// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test"
import { openView, signIn } from "./helpers"

const VIEWS: { nav: string; heading: string }[] = [
  { nav: "Class Overview", heading: "Class Overview" },
  { nav: "My Assistants", heading: "My Assistants" },
  { nav: "Students", heading: "Student Roster" },
  { nav: "Data Hub", heading: "Data Hub" },
  { nav: "Attendance", heading: "Attendance Management" },
  { nav: "Behavioral", heading: "Behavioral Entry" },
  { nav: "Mastery Engine", heading: "Mastery Analysis Engine" },
  { nav: "Reports", heading: "Progress Insight Report" },
  { nav: "Ask EduAgent", heading: "Ask EduAgent" },
]

test("every main page opens from the sidebar", async ({ page }) => {
  await signIn(page)
  for (const view of VIEWS) {
    await openView(page, view.nav)
    await expect(
      page.getByRole("heading", { name: view.heading }),
      `${view.nav} page`,
    ).toBeVisible()
  }
})

test("Exam Marker page opens from the sidebar", async ({ page }) => {
  await signIn(page)
  await openView(page, "Exam Marker")
  await expect(page.locator("nav").getByRole("button", { name: "Exam Marker" })).toBeVisible()
  await expect(page.getByRole("button", { name: /marking scheme/i }).first()).toBeVisible()
})
