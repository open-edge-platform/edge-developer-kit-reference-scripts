// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useRef, useEffect } from "react"
import ChatHeader from "./chatbot/ChatHeader"
import ChatInput from "./chatbot/ChatInput"
import {
  isSendToTelegramIntent,
  matchStudent,
  now,
  parseResponse,
} from "./chatbot/helpers"
import MessageBubble from "./chatbot/MessageBubble"
import SuggestionsList from "./chatbot/SuggestionsList"
import TypingIndicator from "./chatbot/TypingIndicator"
import type { Message, StudentEntry } from "./chatbot/types"

export default function ChatbotView() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      role: "bot",
      content:
        "Hello! I'm EduAgent.\n\nAsk me anything about your students' attendance, behavior, mastery data, or progress reports.",
      time: now(),
    },
  ])
  const [input, setInput] = useState("")
  const [isTyping, setIsTyping] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const nextId = useRef(1)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, isTyping])

  async function sendMessage(text: string) {
    const q = text.trim()
    if (!q || isTyping) return

    setInput("")
    setMessages((prev) => [
      ...prev,
      { id: nextId.current++, role: "user", content: q, time: now() },
    ])
    setIsTyping(true)

    const botId = nextId.current++
    setMessages((prev) => [
      ...prev,
      { id: botId, role: "bot", content: "", time: now() },
    ])

    // ── Telegram send intent — handled locally, no AI call needed ────────────
    if (isSendToTelegramIntent(q)) {
      try {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botId ? { ...m, content: "Looking up student report…" } : m,
          ),
        )
        const studentsRes = await fetch("/api/students")
        const students = (
          studentsRes.ok ? await studentsRes.json() : []
        ) as StudentEntry[]
        const match = matchStudent(q, students)

        if (!match) {
          const list = students.length
            ? students.map((s) => `• ${s.fullName}`).join("\n")
            : "No students found."
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    content: `Which student's report should I send to Telegram? Mention the name in your message.\n\n${list}`,
                  }
                : m,
            ),
          )
        } else {
          const res = await fetch(
            `/api/reports/generate/${encodeURIComponent(match.studentId)}/telegram`,
            { method: "POST" },
          )
          const reply = res.ok
            ? `✅ Report for **${match.fullName}** has been sent to Telegram.`
            : `❌ Could not send report for ${match.fullName}. Make sure an approved report exists for this student.`
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, content: reply } : m)),
          )
        }
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botId
              ? { ...m, content: "Failed to send report — please try again." }
              : m,
          ),
        )
      } finally {
        setIsTyping(false)
      }
      return
    }

    try {
      const res = await fetch("/api/agent/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      })

      if (!res.body) throw new Error("No response body")

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let rawContent = ""

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue
          const raw = line.slice(6).trim()
          if (raw === "[DONE]") break

          let evt: { t: string; agents_used?: string[]; v?: string }
          try {
            evt = JSON.parse(raw)
          } catch {
            continue
          }

          if (evt.t === "start") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botId ? { ...m, agentsUsed: evt.agents_used } : m,
              ),
            )
          } else if (evt.t === "chunk" && evt.v !== undefined) {
            rawContent += evt.v
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botId ? { ...m, content: m.content + evt.v } : m,
              ),
            )
          }
        }
      }

      // Extract reasoning from the full accumulated content after streaming ends
      const { reasoning: extractedReasoning, answer } =
        parseResponse(rawContent)
      if (extractedReasoning || rawContent !== answer) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botId
              ? {
                  ...m,
                  content: answer,
                  reasoning: extractedReasoning || undefined,
                }
              : m,
          ),
        )
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botId
            ? {
                ...m,
                content:
                  "Sorry, I couldn't reach the backend. Make sure the gateway is running on port 8000.",
              }
            : m,
        ),
      )
    } finally {
      setIsTyping(false)
    }
  }

  return (
    <div className="flex-1 flex flex-col max-w-4xl mx-auto w-full h-full min-h-0 p-6">
      <ChatHeader />

      {/* Messages */}
      <div className="flex-1 overflow-y-auto space-y-4 min-h-0 pr-1">
        {messages.map((msg, index) => (
          <MessageBubble
            key={msg.id}
            msg={msg}
            isTyping={isTyping}
            isLast={index === messages.length - 1}
          />
        ))}

        {/* Typing indicator – hidden once the placeholder bubble is present */}
        {isTyping && messages[messages.length - 1]?.role !== "bot" && (
          <TypingIndicator />
        )}
        <div ref={bottomRef} />
      </div>

      {/* Suggestions – shown only before the first user message */}
      {messages.length <= 1 && <SuggestionsList onSelect={sendMessage} />}

      <ChatInput
        inputRef={inputRef}
        value={input}
        onChange={setInput}
        onSend={() => sendMessage(input)}
        disabled={!input.trim() || isTyping}
      />
    </div>
  )
}
