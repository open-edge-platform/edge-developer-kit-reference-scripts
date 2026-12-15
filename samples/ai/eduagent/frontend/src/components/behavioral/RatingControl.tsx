// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

export default function RatingControl({
  value,
  onChange,
}: {
  value: number
  onChange: (val: number) => void
}) {
  return (
    <div className="flex items-center rounded border border-[#c5c5d3] overflow-hidden w-fit shadow-sm">
      {[1, 2, 3, 4].map((num, idx) => (
        <button
          key={num}
          onClick={() => onChange(num)}
          className={`w-8 h-8 flex items-center justify-center text-xs font-semibold tracking-wider transition-colors ${
            idx < 3 ? "border-r border-[#c5c5d3]" : ""
          } ${value === num ? "bg-[#00236f] text-white" : "bg-white text-[#444651] hover:bg-[#dfe3e7]"}`}
        >
          {num}
        </button>
      ))}
    </div>
  )
}
