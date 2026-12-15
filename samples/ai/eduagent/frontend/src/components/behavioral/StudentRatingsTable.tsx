// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { behavioralCategories } from "./helpers"
import RatingControl from "./RatingControl"
import type { BehavioralStudent, Category } from "./types"

export default function StudentRatingsTable({
  students,
  onUpdateRating,
}: {
  students: BehavioralStudent[]
  onUpdateRating: (studentId: string, category: Category, value: number) => void
}) {
  return (
    <div className="bg-[#f6fafe] rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden flex flex-col">
      <div className="grid grid-cols-12 gap-2 px-4 py-2 bg-[#f0f4f8] border-b border-[#c5c5d3] items-center sticky top-0 z-10">
        <div className="col-span-4 text-xs font-semibold text-[#444651] uppercase tracking-wider">
          Student
        </div>
        {behavioralCategories.map((cat) => (
          <div
            key={cat.key}
            className="col-span-2 text-xs font-semibold text-[#444651] uppercase tracking-wider text-center"
          >
            {cat.label}
          </div>
        ))}
      </div>
      <div className="flex flex-col divide-y divide-[#c5c5d3]/50">
        {students.map((student) => (
          <div
            key={student.id}
            className="grid grid-cols-12 gap-2 px-4 py-3 items-center hover:bg-white transition-colors"
          >
            <div className="col-span-4 flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-[#d0e1fb] flex items-center justify-center shrink-0">
                <span className="text-[#00236f] text-sm font-semibold select-none">
                  {student.name
                    .split(" ")
                    .map((n) => n[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase()}
                </span>
              </div>
              <div>
                <p className="text-base font-semibold text-[#171c1f]">
                  {student.name}
                </p>
                <p className="text-sm text-[#444651]">
                  ID: {student.numericId}
                </p>
              </div>
            </div>
            {behavioralCategories.map((cat) => (
              <div key={cat.key} className="col-span-2 flex justify-center">
                <RatingControl
                  value={student.ratings[cat.key]}
                  onChange={(val) => onUpdateRating(student.id, cat.key, val)}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
