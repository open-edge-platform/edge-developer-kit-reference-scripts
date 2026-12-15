// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { AlertTriangle, CheckCircle2 } from "lucide-react"
import type { UploadLogEntry } from "../../lib/studentStorage"

export default function UploadStatusBadge({ log }: { log: UploadLogEntry }) {
  if (log.status === "Success") {
    return (
      <span className="inline-flex items-center gap-1 bg-[#d3e4fe] text-[#00236f] px-3 py-1 rounded-full text-xs font-semibold">
        <CheckCircle2 size={12} />
        Success
        {log.recordCount !== undefined ? ` (${log.recordCount} rows)` : ""}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 bg-[#ffdad6] text-[#93000a] px-3 py-1 rounded-full text-xs font-semibold border border-[#ba1a1a]/20">
      <AlertTriangle size={12} />
      Flagged{log.flagDetail ? ` (${log.flagDetail})` : ""}
    </span>
  )
}
