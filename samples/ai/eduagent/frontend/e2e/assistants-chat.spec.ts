// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test"
import { openView, signIn } from "./helpers"

// No language model runs in CI, so these tests do not check any assistant answer.
test("My Assistants lists the four assistants from the gateway", async ({ page }) => {
  await signIn(page)
  await openView(page, "My Assistants")
  for (const title of [
    "Class Monitor Assistant",
    "Report Writing Assistant",
    "Exam Marking Assistant",
    "Teacher Q&A Assistant",
  ]) {
    await expect(page.getByRole("heading", { name: title })).toBeVisible()
  }
})

test("Ask EduAgent shows the message the teacher sends", async ({ page }) => {
  await signIn(page)
  await openView(page, "Ask EduAgent")
  await expect(page.getByRole("heading", { name: "Ask EduAgent" })).toBeVisible()

  const question = "How is attendance this month?"
  await page.getByPlaceholder(/Ask about attendance/).fill(question)
  await page.getByPlaceholder(/Ask about attendance/).press("Enter")

  await expect(page.getByText(question, { exact: true })).toBeVisible()
})
