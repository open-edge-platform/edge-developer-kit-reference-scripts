// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Pencil, Search } from "lucide-react"
import type { AttendanceRecord } from "../../lib/studentStorage"
import { formatDateFull, filterOptions, toDisplayStatus } from "./helpers"
import type { FilterOption } from "./helpers"
import StatusBadge from "./StatusBadge"

export default function RecordsTable({
  activeFilter,
  onFilterChange,
  searchQuery,
  onSearchChange,
  selectedDate,
  dayRecords,
  filteredRecords,
  onEditRecord,
}: {
  activeFilter: FilterOption
  onFilterChange: (f: FilterOption) => void
  searchQuery: string
  onSearchChange: (q: string) => void
  selectedDate: string | null
  dayRecords: AttendanceRecord[]
  filteredRecords: AttendanceRecord[]
  onEditRecord: (record: AttendanceRecord) => void
}) {
  return (
    <div className="xl:col-span-2 bg-white border border-[#dfe3e7] rounded-lg shadow-sm overflow-hidden flex flex-col">
      {/* Filter bar */}
      <div className="border-b border-[#dfe3e7] p-4 flex flex-wrap items-center gap-3 bg-white">
        {filterOptions.map((f) => (
          <button
            key={f}
            onClick={() => onFilterChange(f)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold tracking-wide border transition-colors ${
              activeFilter === f
                ? "bg-[#1e3a8a] text-[#90a8ff] border-[#1e3a8a]"
                : "bg-white text-[#444651] border-[#c5c5d3] hover:bg-[#dfe3e7]"
            }`}
          >
            {f}
          </button>
        ))}
        <div className="ml-auto flex items-center bg-white border border-[#c5c5d3] rounded-lg px-3 py-1.5">
          <Search size={16} className="text-[#757682] mr-2 shrink-0" />
          <input
            className="bg-transparent border-none outline-none text-sm w-32 focus:ring-0 p-0 text-[#171c1f] placeholder-[#757682]"
            placeholder="Search student..."
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      </div>

      {/* Sub-header showing selected date */}
      {selectedDate && (
        <div className="px-4 py-2 bg-[#f6fafe] border-b border-[#dfe3e7] text-xs text-[#444651]">
          Showing records for{" "}
          <span className="font-semibold text-[#00236f]">
            {formatDateFull(selectedDate)}
          </span>{" "}
          &mdash; {dayRecords.length} student{dayRecords.length !== 1 ? "s" : ""}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto flex-1">
        <table className="w-full text-left border-collapse">
          <thead className="bg-[#f0f4f8] text-xs font-semibold tracking-widest text-[#444651] uppercase sticky top-0 z-10">
            <tr>
              <th className="p-2 pl-4 border-b border-[#dfe3e7]">Student</th>
              <th className="p-2 border-b border-[#dfe3e7]">Status</th>
              <th className="p-2 border-b border-[#dfe3e7]">Reason / Notes</th>
              <th className="p-2 pr-4 border-b border-[#dfe3e7] text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="text-sm text-[#171c1f] divide-y divide-[#dfe3e7]">
            {selectedDate === null ? (
              <tr>
                <td
                  colSpan={4}
                  className="p-6 text-center text-[#444651] text-sm"
                >
                  Select a day above to view records.
                </td>
              </tr>
            ) : filteredRecords.length > 0 ? (
              filteredRecords.map((record) => {
                const initials = record.fullName
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()
                return (
                  <tr
                    key={record.studentId}
                    className="hover:bg-[#f0f4f8] transition-colors"
                  >
                    <td className="p-2 pl-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#d0e1fb] flex items-center justify-center text-xs font-semibold text-[#00236f] shrink-0">
                          {initials}
                        </div>
                        <div>
                          <p className="font-medium">{record.fullName}</p>
                          <p className="text-xs text-[#757682]">
                            {record.studentId}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="p-2">
                      <StatusBadge status={toDisplayStatus(record.status)} />
                    </td>
                    <td className="p-2 text-[#444651] text-xs max-w-[200px] truncate">
                      {record.excuseReason || "—"}
                    </td>
                    <td className="p-2 pr-4 text-right">
                      <button
                        onClick={() => onEditRecord(record)}
                        aria-label={`Edit attendance for ${record.fullName}`}
                        className="text-[#757682] hover:text-[#00236f] transition-colors"
                      >
                        <Pencil size={16} />
                      </button>
                    </td>
                  </tr>
                )
              })
            ) : (
              <tr>
                <td
                  colSpan={4}
                  className="p-6 text-center text-[#444651] text-sm"
                >
                  No records match your filter or search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
