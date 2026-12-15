// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Bot, Loader2, User } from "lucide-react"
import type { Message } from "./types"

export default function MessageBubble({
  msg,
  isTyping,
  isLast,
}: {
  msg: Message
  isTyping: boolean
  isLast: boolean
}) {
  return (
    <div
      className={`flex items-end gap-2 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}
    >
      {/* Avatar */}
      <div
        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mb-0.5 ${
          msg.role === "bot"
            ? "bg-[#00236f] text-white"
            : "bg-[#dce1ff] text-[#264191]"
        }`}
      >
        {msg.role === "bot" ? <Bot size={14} /> : <User size={14} />}
      </div>

      {/* Bubble */}
      <div
        className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm shadow-sm ${
          msg.role === "bot"
            ? "bg-white text-[#00236f] rounded-bl-sm"
            : "bg-[#00236f] text-white rounded-br-sm"
        }`}
      >
        {/* Collapsible reasoning – only for bot messages that have it */}
        {msg.role === "bot" && msg.reasoning && (
          <details className="mb-2 group">
            <summary className="cursor-pointer select-none text-[11px] font-medium text-[#4059aa] hover:text-[#00236f] list-none flex items-center gap-1">
              <span className="transition-transform group-open:rotate-90">
                ▶
              </span>
              Reasoning
            </summary>
            <pre className="mt-1.5 text-[11px] text-[#555] whitespace-pre-wrap font-mono bg-[#f4f5fb] rounded-lg px-3 py-2 leading-relaxed">
              {msg.reasoning}
            </pre>
          </details>
        )}
        <p className="whitespace-pre-wrap">{msg.content}</p>
        {/* Streaming indicator */}
        {isTyping && msg.role === "bot" && isLast && (
          <span className="inline-flex items-center gap-1 mt-1.5 text-[11px] text-[#4059aa]">
            <Loader2 size={11} className="animate-spin" />
            Thinking…
          </span>
        )}
        {/* Agent badges – show which backend agents produced this answer */}
        {msg.agentsUsed && msg.agentsUsed.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {msg.agentsUsed.map((a) => (
              <span
                key={a}
                className="text-[10px] px-1.5 py-0.5 rounded bg-[#dce1ff] text-[#264191]"
              >
                {a}
              </span>
            ))}
          </div>
        )}
        <p className="text-[10px] text-[#90a8ff] mt-1 text-right">
          {msg.time}
        </p>
      </div>
    </div>
  )
}
