// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { FC } from "react"
import type { BehavioralRatings } from "./types"

const BehaviorDots: FC<{ label: string; value: number }> = ({
  label,
  value,
}) => (
  <div className="flex justify-between items-center">
    <span className="text-sm text-[#171c1f] capitalize">{label}</span>
    <div className="flex gap-1">
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className={`w-3 h-3 rounded-full ${i <= value ? "bg-[#00236f]" : "bg-[#dfe3e7]"}`}
        />
      ))}
    </div>
  </div>
)

export default function BehavioralSummary({
  behavioral,
}: {
  behavioral: BehavioralRatings | null
}) {
  return (
    <div>
      <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-3 border-b border-[#dfe3e7] pb-2">
        Behavioral Summary
      </h4>
      {behavioral ? (
        <div className="space-y-2">
          {(
            [
              "participation",
              "collaboration",
              "discipline",
              "responsibility",
            ] as const
          ).map((cat) => (
            <BehaviorDots key={cat} label={cat} value={behavioral[cat]} />
          ))}
          <p className="text-xs text-[#444651] italic mt-2">
            Average across all recorded weeks.
          </p>
        </div>
      ) : (
        <p className="text-sm text-[#757682]">
          No behavioral ratings recorded yet.
        </p>
      )}
    </div>
  )
}
