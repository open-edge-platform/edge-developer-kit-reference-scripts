// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { expect, type Page } from "@playwright/test"
import { fileURLToPath } from "node:url"

const password = process.env.EDUAGENT_TEST_PASSWORD
if (!password) {
  throw new Error("Set EDUAGENT_TEST_PASSWORD to the password for the e2e test user.")
}

export const TEST_USER = {
  email: process.env.EDUAGENT_TEST_EMAIL ?? "e2e-teacher@example.com",
  password,
  name: "E2E Teacher",
  role: "teacher",
}

export const samplePath = (name: string) =>
  fileURLToPath(new URL(`../public/${name}`, import.meta.url))

// There is no seeded user, so create the test user on first use.
export async function ensureTestUser(page: Page) {
  const credentials = { email: TEST_USER.email, password: TEST_USER.password }
  let res = await page.request.post("/api/app/login", { data: credentials })
  if (res.status() === 401) {
    const created = await page.request.post("/api/users", { data: TEST_USER })
    expect(created.ok(), `create test user (HTTP ${created.status()})`).toBe(true)
    res = await page.request.post("/api/app/login", { data: credentials })
  }
  expect(res.ok(), `API login (HTTP ${res.status()})`).toBe(true)
}

// Sign in through the API so the browser context holds the session cookies.
export async function signIn(page: Page) {
  await ensureTestUser(page)
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Class Overview" })).toBeVisible()
}

export async function openView(page: Page, label: string) {
  await page.locator("nav").getByRole("button", { name: label }).click()
}
