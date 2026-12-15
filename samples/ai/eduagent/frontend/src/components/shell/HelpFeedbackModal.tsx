// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState } from "react"
import { HelpCircle, X } from "lucide-react"

export default function HelpFeedbackModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [helpForm, setHelpForm] = useState<{
    type: "Feedback" | "Bug Report"
    subject: string
    message: string
  }>({ type: "Feedback", subject: "", message: "" })
  const [helpSent, setHelpSent] = useState(false)

  if (!open) return null

  const handleClose = () => {
    onClose()
    setHelpSent(false)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30" onClick={handleClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#c5c5d3] bg-[#f6fafe] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HelpCircle size={18} className="text-[#00236f]" />
            <span className="text-sm font-bold text-[#171c1f]">
              Help &amp; Feedback
            </span>
          </div>
          <button
            onClick={handleClose}
            className="p-1 rounded hover:bg-[#dfe3e7] transition-colors text-[#444651]"
          >
            <X size={18} />
          </button>
        </div>

        {helpSent ? (
          <div className="px-6 py-12 flex flex-col items-center gap-3 text-center">
            <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center">
              <svg
                className="w-6 h-6 text-green-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>
            <p className="text-sm font-semibold text-[#171c1f]">
              Your email client has been opened.
            </p>
            <p className="text-xs text-[#757682]">
              Send the pre-filled email to submit your{" "}
              {helpForm.type.toLowerCase()}.
            </p>
            <button
              onClick={() => {
                setHelpSent(false)
                setHelpForm({ type: "Feedback", subject: "", message: "" })
              }}
              className="mt-2 text-xs text-[#00236f] hover:underline"
            >
              Submit another
            </button>
          </div>
        ) : (
          <div className="px-6 py-5 flex flex-col gap-4">
            <div>
              <p className="text-xs font-semibold text-[#444651] uppercase tracking-wider mb-2">
                Type
              </p>
              <div className="flex gap-2">
                {(
                  [
                    {
                      value: "Feedback",
                      emoji: "💡",
                      desc: "Suggestions & ideas",
                      activeClass:
                        "bg-[#dce1ff] border-[#00236f] text-[#00236f]",
                    },
                    {
                      value: "Bug Report",
                      emoji: "🐛",
                      desc: "Something is broken",
                      activeClass:
                        "bg-[#ffdad6] border-[#ba1a1a] text-[#ba1a1a]",
                    },
                  ] as const
                ).map(({ value, emoji, desc, activeClass }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() =>
                      setHelpForm((f) => ({
                        ...f,
                        type: value,
                        // Pre-fill Bug Report template only when message is empty; clear it when switching back
                        message:
                          value === "Bug Report" && !f.message.trim()
                            ? "Steps to reproduce:\n1. \n\nExpected behaviour:\n\nActual behaviour:\n"
                            : value === "Feedback" &&
                                f.message.startsWith("Steps to reproduce:")
                              ? ""
                              : f.message,
                      }))
                    }
                    className={`flex-1 flex flex-col items-center gap-1 py-3 px-2 rounded-xl border-2 transition-all text-center ${
                      helpForm.type === value
                        ? `${activeClass} shadow-sm`
                        : "border-[#c5c5d3] text-[#757682] hover:bg-[#f0f4f8]"
                    }`}
                  >
                    <span className="text-xl">{emoji}</span>
                    <span className="text-xs font-bold leading-tight">
                      {value}
                    </span>
                    <span className="text-[10px] leading-tight opacity-80">
                      {desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-[#444651] uppercase tracking-wider">
                {helpForm.type === "Bug Report" ? "Issue Summary" : "Topic"}
              </label>
              <input
                type="text"
                value={helpForm.subject}
                onChange={(e) =>
                  setHelpForm((f) => ({ ...f, subject: e.target.value }))
                }
                placeholder={
                  helpForm.type === "Bug Report"
                    ? "e.g. Attendance page crashes on load"
                    : "e.g. Suggestion for report export"
                }
                className={`border-2 rounded-lg px-3 py-2 text-sm bg-[#f6fafe] text-[#171c1f] focus:outline-none transition-colors ${
                  helpForm.type === "Bug Report"
                    ? "border-[#ffdad6] focus:border-[#ba1a1a] focus:ring-1 focus:ring-[#ba1a1a]"
                    : "border-[#dce1ff] focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f]"
                }`}
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#444651] uppercase tracking-wider">
                  {helpForm.type === "Bug Report"
                    ? "Bug Details"
                    : "Your Feedback"}
                </label>
                {helpForm.type === "Bug Report" && (
                  <span className="text-[10px] text-[#ba1a1a] font-medium">
                    Include steps to reproduce
                  </span>
                )}
              </div>
              <textarea
                rows={6}
                value={helpForm.message}
                onChange={(e) =>
                  setHelpForm((f) => ({ ...f, message: e.target.value }))
                }
                placeholder={
                  helpForm.type === "Bug Report"
                    ? "Steps to reproduce:\n1. \n\nExpected behaviour:\n\nActual behaviour:"
                    : "Share your feedback or suggestion…"
                }
                className={`border-2 rounded-lg px-3 py-2 text-sm bg-[#f6fafe] text-[#171c1f] focus:outline-none resize-none font-mono transition-colors ${
                  helpForm.type === "Bug Report"
                    ? "border-[#ffdad6] focus:border-[#ba1a1a] focus:ring-1 focus:ring-[#ba1a1a] font-sans"
                    : "border-[#dce1ff] focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] font-sans"
                }`}
              />
            </div>

            <div className="flex justify-end gap-3 pt-1 border-t border-[#dfe3e7]">
              <button
                onClick={handleClose}
                className="px-4 py-2 text-xs font-semibold text-[#444651] rounded-lg border border-[#c5c5d3] hover:bg-[#dfe3e7] transition-colors"
              >
                Cancel
              </button>
              <button
                disabled={!helpForm.subject.trim() || !helpForm.message.trim()}
                onClick={() => {
                  const to = "maintainer@eduagent.app"
                  const subject = encodeURIComponent(
                    `[EduAgent ${helpForm.type}] ${helpForm.subject.trim()}`,
                  )
                  const body = encodeURIComponent(helpForm.message.trim())
                  window.location.href = `mailto:${to}?subject=${subject}&body=${body}`
                  setHelpSent(true)
                }}
                className="px-4 py-2 text-xs font-semibold text-white rounded-lg bg-[#00236f] hover:bg-[#264191] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Send via Email
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
