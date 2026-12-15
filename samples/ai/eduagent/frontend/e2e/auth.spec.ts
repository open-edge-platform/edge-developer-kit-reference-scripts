// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test"
import { TEST_USER, ensureTestUser } from "./helpers"

test.describe("login", () => {
  test("redirects an anonymous visitor to the login page", async ({ page }) => {
    await page.goto("/")
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole("heading", { name: "EduAgent" })).toBeVisible()
    await expect(page.getByText("Sign in to your account")).toBeVisible()
  })

  test("rejects a wrong password", async ({ page }) => {
    await ensureTestUser(page)
    await page.context().clearCookies()
    await page.goto("/login")
    await page.getByPlaceholder("teacher@school.edu").fill(TEST_USER.email)
    await page.getByPlaceholder("••••••••").fill("not-the-password")
    await page.getByRole("button", { name: /sign in/i }).click()
    await expect(page.getByText("Invalid email or password.")).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
  })

  test("signs in with valid credentials", async ({ page }) => {
    await ensureTestUser(page)
    await page.context().clearCookies()
    await page.goto("/login")
    await page.getByPlaceholder("teacher@school.edu").fill(TEST_USER.email)
    await page.getByPlaceholder("••••••••").fill(TEST_USER.password)
    await page.getByRole("button", { name: /sign in/i }).click()
    await expect(page.getByRole("heading", { name: "Class Overview" })).toBeVisible()
  })
})
