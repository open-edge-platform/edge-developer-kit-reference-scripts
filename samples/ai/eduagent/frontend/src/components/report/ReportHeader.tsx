// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Clock } from "lucide-react"
import type { Student } from "../../lib/studentStorage"
import type { ApprovalState } from "./types"

export default function ReportHeader({
  student,
  approval,
  aiGeneratedAt,
  aiLoading,
}: {
  student: Student
  approval: ApprovalState
  aiGeneratedAt: string | null
  aiLoading: boolean
}) {
  return (
    <div className="flex justify-between items-start mt-2 mb-6">
      <div>
        <h3 className="text-lg font-bold text-[#171c1f]">
          {student.fullName}
        </h3>
        <p className="text-sm text-[#444651]">
          Form {student.grade || "-"}
          {student.classSection ? ` \u00b7 Section ${student.classSection}` : ""}
          {" \u00b7 "}ID: {student.id}
        </p>
      </div>
      <div className="text-right shrink-0">
        <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#dfe3e7] text-[#444651] text-xs font-semibold gap-1">
          <Clock size={14} />
          {approval === "pending" ? "Pending Review" : "Approved"}
        </span>
        <p className="text-xs text-[#757682] mt-1">
          {aiGeneratedAt
            ? `Generated: ${new Date(aiGeneratedAt).toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
            : aiLoading
              ? "Generating…"
              : "Not yet generated"}
        </p>
      </div>
    </div>
  )
}
