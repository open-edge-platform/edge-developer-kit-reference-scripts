// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { ClipboardCheck, UploadCloud } from "lucide-react"
import Dropzone from "./Dropzone"

export default function AttendanceUploadCard({
  attendanceDate,
  onAttendanceDateChange,
  onUpload,
}: {
  attendanceDate: string
  onAttendanceDateChange: (date: string) => void
  onUpload: (file: File) => void
}) {
  return (
    <div className="bg-white border border-[#c5c5d3] rounded-xl p-6 shadow-sm flex flex-col gap-4 relative overflow-hidden group">
      <div className="absolute top-0 right-0 w-32 h-32 bg-[#00236f] opacity-5 rounded-bl-full pointer-events-none transition-transform group-hover:scale-110" />
      <div>
        <div className="flex items-center gap-3 mb-1">
          <div className="bg-[#dce1ff] p-2 rounded-lg text-[#00236f]">
            <ClipboardCheck size={18} />
          </div>
          <h3 className="text-sm font-semibold text-[#171c1f]">
            Attendance Upload
          </h3>
        </div>
        <p className="text-xs text-[#444651]">
          Import a CSV file for a single day. Each CSV covers one date.
        </p>
      </div>

      {/* Date picker */}
      <div className="flex flex-col gap-1">
        <label className="text-xs font-semibold text-[#444651] uppercase tracking-wider">
          Attendance Date
        </label>
        <input
          type="date"
          value={attendanceDate}
          onChange={(e) => onAttendanceDateChange(e.target.value)}
          className="border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm text-[#171c1f] bg-[#f6fafe] focus:outline-none focus:ring-2 focus:ring-[#00236f]"
        />
      </div>

      <div className="bg-[#f0f4f8] rounded-lg p-4 border border-[#dfe3e7]">
        <h4 className="text-xs font-semibold text-[#171c1f] mb-2 uppercase tracking-wider">
          Required CSV Columns
        </h4>
        <div className="flex flex-wrap gap-2 text-xs">
          {["studentId", "fullName", "status", "excuseReason"].map((col) => (
            <span
              key={col}
              className="bg-white px-3 py-1 rounded border border-[#c5c5d3] shadow-sm font-medium text-[#00236f]"
            >
              {col}
            </span>
          ))}
        </div>
        <p className="text-xs text-[#444651] mt-2">
          Status values: <em>Present</em>, <em>Late</em>,{" "}
          <em>Late With Excuse</em>, <em>Absence With Excuse</em>,{" "}
          <em>Absent</em>
        </p>
      </div>

      <Dropzone
        id="attendance-file-input"
        accept=".csv"
        icon={UploadCloud}
        title="Drag & drop CSV file here"
        hint="or click to browse"
        accentColor="#00236f"
        onUpload={onUpload}
      />
    </div>
  )
}
