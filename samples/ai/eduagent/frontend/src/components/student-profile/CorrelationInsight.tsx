// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { ChevronDown, RefreshCw, Sparkles } from "lucide-react"

export default function CorrelationInsight({
  insight,
  loading,
  open,
  onToggleOpen,
  generatedAt,
  onRegenerate,
}: {
  insight: string | null
  loading: boolean
  open: boolean
  onToggleOpen: () => void
  generatedAt: string | null
  onRegenerate: () => void
}) {
  if (!insight && !loading) return null

  return (
    <section className="bg-gradient-to-br from-[#00236f] to-[#264191] rounded-xl shadow-md overflow-hidden">
      <div className="px-6 py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-[#90a8ff] shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-white">
              Overall Student Insight
            </h3>
            <p className="text-xs text-[#90a8ff]">
              Cross-domain pattern analysis by Class Monitor Assistant
              {generatedAt && !loading && (
                <span>
                  {" "}
                  &middot;{" "}
                  {new Date(generatedAt).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onRegenerate}
            disabled={loading}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-[#90a8ff] hover:bg-white/10 disabled:opacity-50 transition-colors"
          >
            <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
            {loading ? "Generating…" : "Regenerate"}
          </button>
          <button
            onClick={onToggleOpen}
            className="p-1 rounded hover:bg-white/10 transition-colors"
          >
            <ChevronDown
              size={14}
              className={`text-[#90a8ff] transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
            />
          </button>
        </div>
      </div>
      {open && (
        <div className="px-6 pb-5">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-[#90a8ff]">
              <RefreshCw size={12} className="animate-spin shrink-0" />
              Analysing attendance, behavioral, and mastery patterns…
            </div>
          ) : (
            <p className="text-sm text-[#dce6ff] whitespace-pre-wrap leading-relaxed">
              {insight}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
