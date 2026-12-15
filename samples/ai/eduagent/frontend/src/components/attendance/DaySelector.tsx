// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { formatDateShort } from "./helpers"

export default function DaySelector({
  uploadedDays,
  selectedDate,
  monthLabel,
  onSelectDay,
}: {
  uploadedDays: string[]
  selectedDate: string | null
  monthLabel: string
  onSelectDay: (day: string) => void
}) {
  if (uploadedDays.length === 0) {
    return (
      <div className="bg-[#f0f4f8] border border-[#c5c5d3] rounded-lg px-6 py-4 text-sm text-[#444651]">
        No attendance records uploaded for <strong>{monthLabel}</strong>. Go to{" "}
        <strong>Data Hub</strong> to upload a CSV file.
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs font-semibold text-[#444651] uppercase tracking-wider shrink-0">
        View Day:
      </span>
      {uploadedDays.map((day) => (
        <button
          key={day}
          onClick={() => onSelectDay(day)}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
            selectedDate === day
              ? "bg-[#00236f] text-white border-[#00236f]"
              : "bg-white text-[#444651] border-[#c5c5d3] hover:bg-[#dfe3e7]"
          }`}
        >
          {formatDateShort(day)}
        </button>
      ))}
    </div>
  )
}
