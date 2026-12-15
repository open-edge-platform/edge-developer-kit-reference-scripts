// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { classInsightHandlers } from "../../../../lib/insightRoutes"

export const dynamic = "force-dynamic"

const handlers = classInsightHandlers("behavioral")
export const GET = handlers.GET
export const POST = handlers.POST
