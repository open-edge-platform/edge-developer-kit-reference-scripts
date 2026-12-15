// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Bot, ChevronDown, RefreshCw } from "lucide-react"

export default function ClassInsightPanel({
  insight,
  loading,
  generatedAt,
  open,
  onToggleOpen,
  onRegenerate,
}: {
  insight: string | null
  loading: boolean
  generatedAt: string | null
  open: boolean
  onToggleOpen: () => void
  onRegenerate: () => void
}) {
  if (!insight && !loading) return null

  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden">
      <div
        role="button"
        tabIndex={0}
        className="px-4 py-3 bg-[#f0f4ff] border-b border-[#c5c5d3] flex items-center justify-between gap-3 cursor-pointer hover:bg-[#e8eeff] transition-colors"
        onClick={onToggleOpen}
        onKeyDown={(e) => e.key === "Enter" && onToggleOpen()}
      >
        <div className="flex items-center gap-2">
          <Bot size={15} className="text-[#00236f] shrink-0" />
          <span className="text-sm font-semibold text-[#00236f]">
            Class Monitor Assistant
          </span>
          {generatedAt && !loading && (
            <span className="text-xs text-[#757682]">
              ·{" "}
              {new Date(generatedAt).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => {
              e.stopPropagation()
              onRegenerate()
            }}
            disabled={loading}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold text-[#505f76] hover:bg-[#dfe3e7] disabled:opacity-50 transition-colors"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            {loading ? "Generating…" : "Regenerate"}
          </button>
          <ChevronDown
            size={14}
            className={`text-[#505f76] transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
          />
        </div>
      </div>
      {open && (
        <div className="px-4 py-4">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-[#757682]">
              <RefreshCw size={14} className="animate-spin shrink-0" />
              Generating attendance insight…
            </div>
          ) : (
            <p className="text-sm text-[#171c1f] whitespace-pre-wrap leading-relaxed">
              {insight}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
