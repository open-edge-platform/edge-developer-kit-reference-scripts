// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { RefObject } from "react"
import { Send } from "lucide-react"

export default function ChatInput({
  inputRef,
  value,
  onChange,
  onSend,
  disabled,
}: {
  inputRef: RefObject<HTMLInputElement | null>
  value: string
  onChange: (value: string) => void
  onSend: () => void
  disabled: boolean
}) {
  return (
    <div className="flex gap-2 mt-4 shrink-0">
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onSend()}
        placeholder="Ask about attendance, mastery, behavior…"
        className="flex-1 border border-[#c5c5d3] rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#00236f] bg-white text-[#171c1f] placeholder-[#757682]"
      />
      <button
        onClick={onSend}
        disabled={disabled}
        className="w-10 h-10 rounded-xl bg-[#00236f] text-white flex items-center justify-center hover:bg-[#264191] transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
      >
        <Send size={16} />
      </button>
    </div>
  )
}
