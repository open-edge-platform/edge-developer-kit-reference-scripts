// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Download, Pencil } from "lucide-react"
import type { Student } from "../../lib/studentStorage"

export default function ProfileHeader({
  studentRef,
  student,
  onExport,
  onEdit,
}: {
  studentRef: { id: string; name: string }
  student: Student | null
  onExport: () => void
  onEdit: () => void
}) {
  const initials = studentRef.name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()

  return (
    <div className="bg-white rounded-xl border border-[#c5c5d3] shadow-sm p-6">
      <div className="flex flex-col md:flex-row md:items-start gap-6">
        {/* Avatar */}
        <div className="w-20 h-20 rounded-full bg-[#d0e1fb] flex items-center justify-center border-2 border-[#dce1ff] shrink-0">
          <span className="text-2xl font-bold text-[#00236f]">
            {initials}
          </span>
        </div>

        {/* Name + details */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-bold text-[#171c1f]">
                {studentRef.name}
              </h2>
              <span className="inline-flex items-center px-2 py-1 rounded-full bg-[#d0e1fb] text-[#264191] text-xs font-semibold">
                {studentRef.id}
              </span>
            </div>
            {/* Action buttons */}
            <div className="flex gap-2 shrink-0">
              <button
                onClick={onExport}
                title="Export profile as JSON"
                className="px-3 py-1.5 rounded-lg border border-[#c5c5d3] text-[#444651] hover:bg-[#dfe3e7] transition-colors text-xs font-semibold flex items-center gap-1.5"
              >
                <Download size={13} />
              </button>
              <button
                onClick={onEdit}
                disabled={!student}
                title="Edit student profile"
                className="px-3 py-1.5 rounded-lg bg-[#00236f] text-white shadow-sm hover:opacity-90 transition-opacity text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Pencil size={13} />
              </button>
            </div>
          </div>

          {/* Profile meta grid */}
          {student ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">
              {[
                {
                  label: "Form",
                  value: student.grade ? `Form ${student.grade}` : "-",
                },
                {
                  label: "Date of Birth",
                  value: student.dob
                    ? new Date(student.dob).toLocaleDateString("en-US", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })
                    : "-",
                },
                {
                  label: "Gender",
                  value: student.gender
                    ? student.gender.charAt(0).toUpperCase() +
                      student.gender.slice(1)
                    : "-",
                },
                { label: "Section", value: student.classSection || "-" },
                {
                  label: "Enrolled",
                  value: student.enrollmentDate || "-",
                },
                {
                  label: "Guardian",
                  value: student.guardianName || "-",
                },
                { label: "Phone", value: student.contactNumber || "-" },
                { label: "Email", value: student.contactEmail || "-" },
              ].map((item) => (
                <div key={item.label} className="min-w-0">
                  <p className="text-[10px] font-semibold text-[#757682] uppercase tracking-wider">
                    {item.label}
                  </p>
                  <p className="text-xs font-semibold text-[#171c1f] mt-0.5 truncate">
                    {item.value}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[#757682]">
              Student not found in roster.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
