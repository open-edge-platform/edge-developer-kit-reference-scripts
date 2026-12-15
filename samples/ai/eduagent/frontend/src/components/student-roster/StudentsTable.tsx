// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Pencil, Trash2 } from "lucide-react"
import type { Student } from "../../lib/studentStorage"
import { AttendanceBadge, BehaviorBadge, MasteryBadge } from "./Badges"

export default function StudentsTable({
  students,
  hasAnyStudents,
  attRates,
  behavAvgs,
  masteryLevel,
  selectedRows,
  onToggleRow,
  onToggleAll,
  onOpenStudent,
  onEditStudent,
  onDeleteStudent,
  onAddStudent,
  onImportClick,
}: {
  students: Student[]
  hasAnyStudents: boolean
  attRates: Record<string, number | null>
  behavAvgs: Record<string, number | null>
  masteryLevel: Record<string, string | null>
  selectedRows: string[]
  onToggleRow: (id: string) => void
  onToggleAll: () => void
  onOpenStudent: (s: { id: string; name: string }) => void
  onEditStudent: (s: Student) => void
  onDeleteStudent: (id: string) => void
  onAddStudent: () => void
  onImportClick: () => void
}) {
  return (
    <div className="overflow-x-auto flex-1">
      <table className="w-full text-left border-collapse">
        <thead className="bg-[#f0f4f8] sticky top-0 z-10 border-b border-[#c5c5d3]/50">
          <tr>
            <th className="py-2 px-4 w-12">
              <input
                className="rounded border-[#c5c5d3] text-[#00236f] focus:ring-[#00236f]"
                type="checkbox"
                checked={
                  selectedRows.length === students.length && students.length > 0
                }
                onChange={onToggleAll}
              />
            </th>
            {[
              "Name",
              "Student ID",
              "Gender",
              "Attendance",
              "Behavior",
              "Overall Level",
            ].map((h) => (
              <th
                key={h}
                className="py-2 px-4 text-xs font-semibold text-[#444651] uppercase tracking-wider"
              >
                {h}
              </th>
            ))}
            <th className="py-2 px-4 text-xs font-semibold text-[#444651] uppercase tracking-wider text-right">
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="text-sm text-[#171c1f] divide-y divide-[#c5c5d3]/30">
          {students.map((student, index) => (
            <tr
              key={student.id}
              className={`hover:bg-[#dce1ff]/30 transition-colors group ${
                index % 2 !== 0 ? "bg-[#f6fafe]" : ""
              }`}
            >
              <td className="py-2 px-4">
                <input
                  className="rounded border-[#c5c5d3] text-[#00236f] focus:ring-[#00236f]"
                  type="checkbox"
                  checked={selectedRows.includes(student.id)}
                  onChange={() => onToggleRow(student.id)}
                />
              </td>
              <td className="py-2 px-4">
                <button
                  onClick={() =>
                    onOpenStudent({ id: student.id, name: student.fullName })
                  }
                  className="font-medium text-[#00236f] hover:underline text-left"
                >
                  {student.fullName}
                </button>
              </td>
              <td className="py-2 px-4 text-[#444651]">{student.id}</td>
              <td className="py-2 px-4 capitalize">{student.gender}</td>
              <td className="py-2 px-4">
                <AttendanceBadge rate={attRates[student.id] ?? null} />
              </td>
              <td className="py-2 px-4">
                <BehaviorBadge avg={behavAvgs[student.id] ?? null} />
              </td>
              <td className="py-2 px-4">
                <MasteryBadge level={masteryLevel[student.id] ?? null} />
              </td>
              <td className="py-2 px-4 text-right flex items-center justify-end gap-1">
                <button
                  onClick={() => onEditStudent(student)}
                  className="text-[#444651] hover:text-[#00236f] p-1 rounded hover:bg-[#dfe3e7] transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                  title="Edit student"
                >
                  <Pencil size={18} />
                </button>
                <button
                  onClick={() => onDeleteStudent(student.id)}
                  className="text-[#444651] hover:text-[#ba1a1a] p-1 rounded hover:bg-[#ffdad6] transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                  title="Delete student"
                >
                  <Trash2 size={18} />
                </button>
              </td>
            </tr>
          ))}
          {students.length === 0 && (
            <tr>
              <td colSpan={8} className="py-12 text-center text-[#444651]">
                {!hasAnyStudents ? (
                  <span>
                    No students yet.{" "}
                    <div>
                      <button
                        onClick={onAddStudent}
                        className="text-[#00236f] underline hover:no-underline"
                      >
                        Add a student manually
                      </button>{" "}
                      or use{" "}
                      <button
                        onClick={onImportClick}
                        className="text-[#00236f] underline hover:no-underline"
                      >
                        Import CSV
                      </button>
                      .
                    </div>
                  </span>
                ) : (
                  "No students found matching your search."
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
