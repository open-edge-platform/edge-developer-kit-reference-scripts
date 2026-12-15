// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { FileText, ScanSearch } from "lucide-react"
import Dropzone from "./Dropzone"

export default function MasteryUploadCard({
  onUpload,
}: {
  onUpload: (file: File) => void
}) {
  return (
    <div className="bg-white border border-[#c5c5d3] rounded-xl p-6 shadow-sm flex flex-col gap-4 relative overflow-hidden group">
      <div className="absolute top-0 right-0 w-32 h-32 bg-[#505f76] opacity-5 rounded-bl-full pointer-events-none transition-transform group-hover:scale-110" />
      <div>
        <div className="flex items-center gap-3 mb-1">
          <div className="bg-[#d3e4fe] p-2 rounded-lg text-[#505f76]">
            <ScanSearch size={18} />
          </div>
          <h3 className="text-sm font-semibold text-[#171c1f]">
            Mastery Upload
          </h3>
        </div>
        <p className="text-xs text-[#444651]">
          Import a mastery CSV file — the engine maps each learning standard to
          mastery status against the curriculum standards reference table.
        </p>
      </div>
      <div className="bg-[#f0f4f8] rounded-lg p-4 border border-[#dfe3e7]">
        <h4 className="text-xs font-semibold text-[#171c1f] mb-2 uppercase tracking-wider">
          Required CSV Columns
        </h4>
        <div className="flex flex-wrap gap-2 text-xs">
          {[
            "studentId",
            "fullName",
            "subject",
            "examGrade",
            "achievedLevel",
            "standardCode",
            "description",
            "status",
          ].map((col) => (
            <span
              key={col}
              className="bg-white px-3 py-1 rounded border border-[#c5c5d3] shadow-sm font-medium text-[#505f76]"
            >
              {col}
            </span>
          ))}
        </div>
        <p className="text-xs text-[#444651] mt-2">
          Status values: <em>Achieved</em>, <em>Not Achieved</em>
        </p>
      </div>
      <Dropzone
        id="mastery-file-input"
        accept=".csv"
        icon={FileText}
        title="Drag & drop mastery CSV file here"
        hint="or click to browse"
        accentColor="#505f76"
        onUpload={onUpload}
      />
    </div>
  )
}
