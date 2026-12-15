// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test"
import { openView, samplePath, signIn } from "./helpers"

// Runs in order: the attendance and mastery uploads refer to the imported students.
test.describe.configure({ mode: "serial" })

test("imports the sample students CSV", async ({ page }) => {
  await signIn(page)
  await openView(page, "Students")
  await expect(page.getByRole("heading", { name: "Student Roster" })).toBeVisible()

  await page.locator('input[type="file"]').setInputFiles(samplePath("sample_students.csv"))

  await expect(page.getByText(/Successfully imported \d+ students?\./)).toBeVisible()
  // Re-importing adds the students again, so a local re-run can show a name twice.
  await expect(page.getByText("Nurul Ain binti Razali").first()).toBeVisible()
  await expect(page.getByText("Muhammad Haziq bin Zulkifli").first()).toBeVisible()
})

test("stores the imported students", async ({ page }) => {
  await signIn(page)
  const res = await page.request.get("/api/students?limit=100")
  expect(res.ok()).toBe(true)
  expect(JSON.stringify(await res.json())).toContain("STU-1001")
})

test("uploads the sample attendance CSV in the Data Hub", async ({ page }) => {
  await signIn(page)
  await openView(page, "Data Hub")
  await expect(page.getByRole("heading", { name: "Data Hub" })).toBeVisible()

  await page.locator('input[type="date"]').fill("2026-03-02")
  await page.locator("#attendance-file-input").setInputFiles(samplePath("sample_attendance.csv"))
  await page.getByRole("button", { name: "Upload Now" }).click()

  const row = page.getByRole("row", { name: /sample_attendance\.csv/ }).first()
  await expect(row).toBeVisible()
  await expect(row).toContainText("Success")
})

test("uploads the sample mastery CSV in the Data Hub", async ({ page }) => {
  await signIn(page)
  await openView(page, "Data Hub")

  await page.locator("#mastery-file-input").setInputFiles(samplePath("sample_standard_records.csv"))
  await page.getByRole("button", { name: "Upload Now" }).click()

  const row = page.getByRole("row", { name: /sample_standard_records\.csv/ }).first()
  await expect(row).toBeVisible()
  await expect(row).toContainText("Success")
})
