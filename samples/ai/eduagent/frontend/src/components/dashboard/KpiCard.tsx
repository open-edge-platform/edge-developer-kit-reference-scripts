// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { LucideIcon } from "lucide-react"
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react"

export function DeltaBadge({
  value,
  suffix = "",
  label,
}: {
  value: number | null
  suffix?: string
  label?: string
}) {
  if (value === null) return null
  const up = value > 0
  const flat = value === 0
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight
  const color = flat
    ? "bg-[#eaeef2] text-[#444651]"
    : up
      ? "bg-[#d7f5e0] text-[#1b6d3a]"
      : "bg-[#ffdad6] text-[#93000a]"
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-semibold ${color}`}
      title={label}
    >
      <Icon size={12} />
      {up ? "+" : ""}
      {value}
      {suffix}
    </span>
  )
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const points = values
    .map(
      (v, i) =>
        `${(i / (values.length - 1)) * 100},${28 - ((v - min) / range) * 24}`,
    )
    .join(" ")
  return (
    <svg
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      className="w-full h-8 mt-2"
      aria-hidden
    >
      <polyline
        points={points}
        fill="none"
        stroke="#00236f"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default function KpiCard({
  label,
  icon: Icon,
  value,
  unit,
  delta,
  deltaSuffix,
  deltaLabel,
  footer,
  tone = "default",
  sparkline,
  progress,
  onClick,
}: {
  label: string
  icon: LucideIcon
  value: string
  unit?: string
  delta?: number | null
  deltaSuffix?: string
  deltaLabel?: string
  footer: string
  tone?: "default" | "alert" | "good"
  sparkline?: number[]
  progress?: number | null
  onClick?: () => void
}) {
  const accent =
    tone === "alert"
      ? "border-l-4 border-l-[#ba1a1a]"
      : tone === "good"
        ? "border-l-4 border-l-[#1b6d3a]"
        : ""
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`text-left bg-white rounded-xl p-5 border border-[#c5c5d3] shadow-sm flex flex-col transition-shadow enabled:hover:shadow-md disabled:cursor-default ${accent}`}
    >
      <div className="flex justify-between items-start gap-2">
        <h3 className="text-xs font-semibold text-[#444651] uppercase tracking-wider">
          {label}
        </h3>
        <div className="p-1.5 bg-[#d0e1fb] rounded-full text-[#00236f] shrink-0">
          <Icon size={16} />
        </div>
      </div>
      <div className="flex items-end gap-2 mt-1">
        <span className="text-3xl font-bold text-[#171c1f] leading-tight">
          {value}
        </span>
        {unit && (
          <span className="text-sm text-[#444651] mb-1">{unit}</span>
        )}
        {delta !== undefined && (
          <span className="mb-1.5">
            <DeltaBadge value={delta} suffix={deltaSuffix} label={deltaLabel} />
          </span>
        )}
      </div>
      {sparkline && <Sparkline values={sparkline} />}
      {progress !== undefined && progress !== null && (
        <div className="w-full bg-[#dfe3e7] rounded-full h-1.5 mt-3">
          <div
            className="bg-[#00236f] h-1.5 rounded-full"
            style={{ width: `${Math.min(Math.max(progress, 0), 100)}%` }}
          />
        </div>
      )}
      <p className="text-xs text-[#444651] mt-auto pt-2">{footer}</p>
    </button>
  )
}
