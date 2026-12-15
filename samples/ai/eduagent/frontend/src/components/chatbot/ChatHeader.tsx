// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Bot, Sparkles } from "lucide-react"

export default function ChatHeader() {
  return (
    <div className="bg-[#00236f] rounded-xl px-6 py-4 flex items-center gap-3 mb-4 shadow-sm shrink-0">
      <div className="w-9 h-9 rounded-full bg-[#4059aa] flex items-center justify-center shrink-0">
        <Bot size={20} className="text-white" />
      </div>
      <div>
        <h2 className="text-white font-semibold text-base leading-tight">
          Ask EduAgent
        </h2>
        <p className="text-[#90a8ff] text-xs">
          Chat with your class data
        </p>
      </div>
      <Sparkles size={18} className="text-[#90a8ff] ml-auto" />
    </div>
  )
}
