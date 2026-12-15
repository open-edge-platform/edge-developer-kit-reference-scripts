// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { SUGGESTIONS } from "./helpers"

export default function SuggestionsList({
  onSelect,
}: {
  onSelect: (text: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-2 mt-3 shrink-0">
      {SUGGESTIONS.map((s) => (
        <button
          key={s}
          onClick={() => onSelect(s)}
          className="text-xs px-3 py-1.5 rounded-full border border-[#c5c5d3] text-[#444651] hover:bg-[#dfe3e7] transition-colors bg-white shadow-sm"
        >
          {s}
        </button>
      ))}
    </div>
  )
}
