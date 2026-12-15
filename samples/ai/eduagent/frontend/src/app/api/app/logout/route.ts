// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

export async function POST() {
  const response = NextResponse.json({ message: "Logged out" })
  // Clear both the app session and the Payload token
  response.cookies.delete("app-session")
  response.cookies.delete("payload-token")
  return response
}
