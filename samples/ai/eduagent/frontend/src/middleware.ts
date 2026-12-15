// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

export function middleware(request: NextRequest) {
    const token = request.cookies.get("app-session")
    const { pathname } = request.nextUrl

    // Pass through login page, Payload admin panel, all API routes, Next.js
    // internals, and static asset files (anything with a file extension).
    if (
        pathname === "/login" ||
        pathname.startsWith("/admin") ||
        pathname.startsWith("/api/") ||
        pathname.startsWith("/_next/") ||
        pathname.startsWith("/favicon") ||
        /\.[a-zA-Z0-9]+$/.test(pathname)
    ) {
        return NextResponse.next()
    }

    if (!token) {
        return NextResponse.redirect(new URL("/login", request.url))
    }

    return NextResponse.next()
}

export const config = {
    matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
}
