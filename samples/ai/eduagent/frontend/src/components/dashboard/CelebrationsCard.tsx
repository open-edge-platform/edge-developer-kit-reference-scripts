// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { PartyPopper } from "lucide-react"
import type { Celebration } from "./analytics"
import type { StudentRef } from "./types"

export default function CelebrationsCard({
  celebrations,
  onOpenStudent,
}: {
  celebrations: Celebration[]
  onOpenStudent: (s: StudentRef) => void
}) {
  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm flex flex-col overflow-hidden">
      <div className="px-5 py-3 border-b border-[#c5c5d3] bg-[#f6fafe] flex items-center gap-2">
        <PartyPopper size={18} className="text-[#1b6d3a]" />
        <h2 className="text-base font-semibold text-[#171c1f]">
          Celebrate Progress
        </h2>
      </div>
      {celebrations.length === 0 ? (
        <div className="p-8 text-center text-sm text-[#757682]">
          Improvements in mastery level, behavior, or perfect attendance will appear
          here.
        </div>
      ) : (
        <ul className="divide-y divide-[#eaeef2] max-h-[340px] overflow-y-auto">
          {celebrations.map((c) => (
            <li
              key={c.id}
              className="px-5 py-2.5 flex items-center justify-between gap-3"
            >
              <button
                onClick={() => onOpenStudent({ id: c.id, name: c.name })}
                className="text-sm font-medium text-[#00236f] hover:underline text-left truncate"
              >
                {c.name}
              </button>
              <span className="shrink-0 px-2 py-0.5 bg-[#d7f5e0] text-[#1b6d3a] rounded-full text-[11px] font-semibold">
                {c.reason}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
