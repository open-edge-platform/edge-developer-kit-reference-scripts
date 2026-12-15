// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useRef } from "react"
import { ListFilter, X } from "lucide-react"
import { EMPTY_FILTERS, type RosterFilters } from "./types"

export default function FilterDropdown({
  open,
  onOpenChange,
  filters,
  onFiltersChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  filters: RosterFilters
  onFiltersChange: (filters: RosterFilters) => void
}) {
  const filterRef = useRef<HTMLDivElement>(null)
  const activeFilterCount = Object.values(filters).filter(Boolean).length

  // Close filter dropdown on outside click
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node))
        onOpenChange(false)
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [open, onOpenChange])

  const setFilter = (patch: Partial<RosterFilters>) =>
    onFiltersChange({ ...filters, ...patch })

  return (
    <div className="relative" ref={filterRef}>
      <button
        onClick={() => onOpenChange(!open)}
        className={`flex items-center gap-1 px-2 py-2 border rounded-lg transition-colors text-xs font-semibold ${
          activeFilterCount > 0
            ? "border-[#00236f] bg-[#dce1ff] text-[#00236f]"
            : "border-[#c5c5d3] text-[#444651] hover:bg-[#dfe3e7]"
        }`}
      >
        <ListFilter size={18} />
        Filter
        {activeFilterCount > 0 && (
          <span className="ml-0.5 bg-[#00236f] text-white rounded-full text-[10px] w-4 h-4 flex items-center justify-center font-bold">
            {activeFilterCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 bg-white border border-[#c5c5d3] rounded-xl shadow-lg p-4 w-64 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#171c1f] uppercase tracking-wider">
              Filters
            </span>
            {activeFilterCount > 0 && (
              <button
                onClick={() => onFiltersChange(EMPTY_FILTERS)}
                className="flex items-center gap-1 text-[11px] text-[#ba1a1a] hover:underline"
              >
                <X size={11} /> Clear all
              </button>
            )}
          </div>

          {/* Gender */}
          <div>
            <p className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider mb-1.5">
              Gender
            </p>
            <div className="flex flex-wrap gap-1">
              {[
                ["", "All"],
                ["female", "Female"],
                ["male", "Male"],
                ["other", "Other"],
              ].map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setFilter({ gender: val })}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                    filters.gender === val
                      ? "bg-[#00236f] text-white border-[#00236f]"
                      : "border-[#c5c5d3] text-[#444651] hover:bg-[#dfe3e7]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Attendance */}
          <div>
            <p className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider mb-1.5">
              Attendance
            </p>
            <div className="flex flex-wrap gap-1">
              {[
                ["", "All"],
                ["high", "≥90%"],
                ["medium", "75–89%"],
                ["low", "<75%"],
                ["none", "No data"],
              ].map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setFilter({ attendance: val })}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                    filters.attendance === val
                      ? "bg-[#00236f] text-white border-[#00236f]"
                      : "border-[#c5c5d3] text-[#444651] hover:bg-[#dfe3e7]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Behavior */}
          <div>
            <p className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider mb-1.5">
              Behavior
            </p>
            <div className="flex flex-wrap gap-1">
              {[
                ["", "All"],
                ["4", "Exemplary"],
                ["3", "Consistent"],
                ["2", "Developing"],
                ["1", "Needs Support"],
                ["none", "No data"],
              ].map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setFilter({ behavior: val })}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                    filters.behavior === val
                      ? "bg-[#00236f] text-white border-[#00236f]"
                      : "border-[#c5c5d3] text-[#444651] hover:bg-[#dfe3e7]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Overall level */}
          <div>
            <p className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider mb-1.5">
              Overall Level
            </p>
            <div className="flex flex-wrap gap-1">
              {[
                ["", "All"],
                ["l5", "L5+"],
                ["l4", "L4"],
                ["l3", "L3"],
                ["l12", "L1–2"],
                ["none", "No data"],
              ].map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setFilter({ level: val })}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                    filters.level === val
                      ? "bg-[#00236f] text-white border-[#00236f]"
                      : "border-[#c5c5d3] text-[#444651] hover:bg-[#dfe3e7]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
