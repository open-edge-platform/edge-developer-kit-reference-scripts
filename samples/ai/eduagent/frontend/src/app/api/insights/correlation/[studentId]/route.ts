// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { studentInsightHandlers } from "../../../../../lib/insightRoutes"

export const dynamic = "force-dynamic"

const handlers = studentInsightHandlers("holistic")
export const GET = handlers.GET
export const POST = handlers.POST
