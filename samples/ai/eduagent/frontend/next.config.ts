// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { withPayload } from "@payloadcms/next/withPayload"
import type { NextConfig } from "next"

const nextConfig: NextConfig = { allowedDevOrigins: ['10.158.108.62'], agentRules: false }

export default withPayload(nextConfig)
