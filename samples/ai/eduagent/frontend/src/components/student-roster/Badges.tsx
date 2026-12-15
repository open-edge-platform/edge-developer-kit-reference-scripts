// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export function AttendanceBadge({ rate }: { rate: number | null }) {
  if (rate === null) return <span className="text-xs text-[#757682]">—</span>
  const cls =
    rate >= 90
      ? "bg-green-100 text-green-800 border-green-200"
      : rate >= 75
        ? "bg-[#ffedd5] text-[#9a3412] border-[#ffedd5]"
        : "bg-[#ffdad6] text-[#93000a] border-[#ffdad6]"
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide border ${cls}`}
    >
      {rate}%
    </span>
  )
}

export function BehaviorBadge({ avg }: { avg: number | null }) {
  if (avg === null) return <span className="text-xs text-[#757682]">—</span>
  const label =
    avg >= 4
      ? "Exemplary"
      : avg >= 3
        ? "Consistent"
        : avg >= 2
          ? "Developing"
          : "Needs Support"
  const cls =
    avg >= 4
      ? "bg-[#dce1ff] text-[#264191] border-[#dce1ff]"
      : avg >= 3
        ? "bg-green-100 text-green-800 border-green-200"
        : avg >= 2
          ? "bg-[#ffedd5] text-[#9a3412] border-[#ffedd5]"
          : "bg-[#ffdad6] text-[#93000a] border-[#ffdad6]"
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide border ${cls}`}
    >
      {label}
    </span>
  )
}

export function MasteryBadge({ level }: { level: string | null }) {
  if (!level) return <span className="text-xs text-[#757682]">—</span>
  const num = parseInt(level.replace(/\D/g, ""), 10)
  const cls =
    num >= 5
      ? "bg-[#dce1ff] text-[#264191] border-[#dce1ff]"
      : num === 4
        ? "bg-[#d3e4fe] text-[#0b1c30] border-[#d3e4fe]"
        : num === 3
          ? "bg-[#eaeef2] text-[#444651] border-[#c5c5d3]"
          : "bg-[#ffdad6] text-[#93000a] border-[#ffdad6]"
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide border ${cls}`}
    >
      {level}
    </span>
  )
}
