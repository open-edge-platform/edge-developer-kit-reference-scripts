// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState } from "react"
import { X } from "lucide-react"
import type {
  AttendanceRawStatus,
  AttendanceRecord,
} from "../../lib/studentStorage"
import { formatDateFull } from "./helpers"

const STATUS_OPTIONS: AttendanceRawStatus[] = [
  "Present",
  "Late",
  "Late With Excuse",
  "Absence With Excuse",
  "Absent",
]

export default function EditRecordDialog({
  record,
  dateStr,
  onSave,
  onClose,
}: {
  record: AttendanceRecord
  dateStr: string
  onSave: (updated: AttendanceRecord) => Promise<void>
  onClose: () => void
}) {
  const [status, setStatus] = useState<AttendanceRawStatus>(record.status)
  const [reason, setReason] = useState(record.excuseReason)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      await onSave({
        ...record,
        status,
        excuseReason: status === "Present" ? "" : reason.trim(),
      })
      onClose()
    } catch {
      setError("Could not save changes. Please try again.")
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit attendance record"
        className="w-full max-w-md bg-white rounded-lg shadow-xl border border-[#dfe3e7]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between p-4 border-b border-[#dfe3e7]">
          <div>
            <h3 className="text-lg font-bold text-[#171c1f]">
              Edit attendance
            </h3>
            <p className="text-xs text-[#444651]">
              {record.fullName} ({record.studentId}) &middot;{" "}
              {formatDateFull(dateStr)}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-[#757682] hover:text-[#00236f]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm font-medium text-[#171c1f]">
            Status
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AttendanceRawStatus)}
              className="border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm bg-white"
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-[#171c1f]">
            Reason / Notes
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              disabled={status === "Present"}
              className="border border-[#c5c5d3] rounded-lg px-3 py-2 text-sm disabled:bg-[#f0f4f8]"
              placeholder="Optional"
            />
          </label>
          {error && <p className="text-sm text-[#ba1a1a]">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-[#dfe3e7]">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#c5c5d3] text-sm font-semibold text-[#444651] hover:bg-[#f0f4f8]"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#00236f] text-white text-sm font-semibold hover:bg-[#1e3a8a] disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  )
}
