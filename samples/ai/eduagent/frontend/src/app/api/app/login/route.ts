// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { NextResponse } from "next/server"
import { getPayload } from "payload"
import config from "@payload-config"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const payload = await getPayload({ config })

  let email: string, password: string
  try {
    ;({ email, password } = await request.json())
  } catch {
    return NextResponse.json({ errors: [{ message: "Invalid request body." }] }, { status: 400 })
  }

  try {
    const result = await payload.login({
      collection: "users",
      data: { email, password },
    })

    const secondsUntilExpiry =
      result.exp ? result.exp - Math.floor(Date.now() / 1000) : 60 * 60 * 2

    const cookieOpts = {
      httpOnly: true,
      path: "/",
      sameSite: "lax" as const,
      maxAge: secondsUntilExpiry,
    }

    const response = NextResponse.json({ user: result.user })
    // app-session is what the middleware checks — only set by this route, never by /admin login
    response.cookies.set("app-session", result.token!, cookieOpts)
    // payload-token is still needed so Payload's collection APIs (students, attendance, etc.) work
    response.cookies.set("payload-token", result.token!, cookieOpts)
    return response
  } catch {
    return NextResponse.json(
      { errors: [{ message: "Invalid email or password." }] },
      { status: 401 },
    )
  }
}
