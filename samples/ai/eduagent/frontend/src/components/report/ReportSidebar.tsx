// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileDown,
  FileSearch,
  FolderOpen,
  Save,
  Send,
  User,
} from "lucide-react"
import type { Student } from "../../lib/studentStorage"
import type { ApprovalState } from "./types"

const BUTTON =
  "w-full bg-[#eaeef2] text-[#00236f] text-xs font-semibold py-2.5 rounded-lg border border-[#c5c5d3] hover:bg-[#dfe3e7] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"

export default function ReportSidebar({
  student,
  teacherNotes,
  onTeacherNotesChange,
  approvedBy,
  onApprovedByChange,
  approval,
  hasReport,
  checksAvailable,
  dirty,
  saving,
  errorCount,
  warningCount,
  message,
  onSave,
  onApprove,
  telegramSending,
  telegramSent,
  onResendTelegram,
}: {
  student: Student
  teacherNotes: string
  onTeacherNotesChange: (notes: string) => void
  approvedBy: string
  onApprovedByChange: (name: string) => void
  approval: ApprovalState
  hasReport: boolean
  /** False for reports created before evidence snapshots existed */
  checksAvailable: boolean
  dirty: boolean
  saving: boolean
  errorCount: number
  warningCount: number
  message: string | null
  onSave: () => void
  onApprove: () => void
  telegramSending: boolean
  telegramSent: boolean
  onResendTelegram: () => void
}) {
  const approved = approval === "approved"
  const pdfUrl = (view: "parent" | "full") =>
    `/api/reports/generate/${encodeURIComponent(student.id)}/pdf?view=${view}`

  return (
    <div className="space-y-4 border-t lg:border-t-0 lg:border-l border-[#dfe3e7] pt-6 lg:pt-0 lg:pl-6">
      {/* Profile */}
      <div className="bg-[#f0f4f8] p-4 rounded-lg border border-[#dfe3e7] space-y-2 text-sm">
        <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-1">
          Student Profile
        </h4>
        <p>
          <span className="text-[#757682]">Guardian: </span>
          {student.guardianName || "-"}
        </p>
        <p>
          <span className="text-[#757682]">Phone: </span>
          {student.contactNumber || "-"}
        </p>
        <p>
          <span className="text-[#757682]">Email: </span>
          {student.contactEmail || "-"}
        </p>
      </div>

      {/* Teacher comment */}
      <div>
        <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-1">
          Teacher&apos;s Comment
        </h4>
        <p className="text-xs text-[#757682] mb-2">Printed for parents in your own words.</p>
        <textarea
          className="w-full h-28 p-3 border border-[#c5c5d3] rounded-lg text-sm bg-[#f6fafe] focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] outline-none resize-none text-[#171c1f] placeholder-[#757682] disabled:opacity-70"
          placeholder="Add a personal note for the family..."
          value={teacherNotes}
          disabled={approved}
          onChange={(e) => onTeacherNotesChange(e.target.value)}
        />
      </div>

      {/* Evidence checks */}
      {checksAvailable && !approved && (
        <div className="bg-[#f0f4f8] p-4 rounded-lg border border-[#dfe3e7] text-sm space-y-1">
          <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-1">
            Evidence Checks
          </h4>
          {errorCount === 0 && warningCount === 0 ? (
            <p className="flex items-center gap-2 text-[#14532d]">
              <CheckCircle2 size={14} /> Every statement matches the evidence.
            </p>
          ) : (
            <>
              {errorCount > 0 && (
                <p className="flex items-center gap-2 text-[#93000a]">
                  <AlertCircle size={14} /> {errorCount} must be fixed
                </p>
              )}
              {warningCount > 0 && (
                <p className="flex items-center gap-2 text-[#8a4b00]">
                  <AlertTriangle size={14} /> {warningCount} to review
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Distribution */}
      <div className="bg-[#f0f4f8] p-4 rounded-lg border border-[#dfe3e7]">
        <h4 className="text-xs font-semibold tracking-widest uppercase text-[#444651] mb-2">
          Distribution List
        </h4>
        <ul className="space-y-2 text-sm text-[#171c1f]">
          <li className="flex items-center gap-2">
            <User size={16} className="text-[#757682]" />
            Parent Portal
          </li>
          <li className="flex items-center gap-2">
            <FolderOpen size={16} className="text-[#757682]" />
            Student File
          </li>
        </ul>
      </div>

      {/* Approval */}
      <div className="pt-4 border-t border-[#dfe3e7] space-y-3">
        {message && (
          <p className="text-xs text-[#93000a] bg-[#ffdad6] rounded px-2 py-1">{message}</p>
        )}
        {approved ? (
          <>
            <div className="bg-[#d3e4fe] text-[#001d35] p-3 rounded-lg text-sm flex items-center gap-2 border border-[#b6c4ff]">
              <CheckCircle2 size={16} className="shrink-0" />
              Approved{approvedBy ? ` by ${approvedBy}` : ""}
            </div>
            <a href={pdfUrl("parent")} target="_blank" rel="noopener noreferrer" className={BUTTON}>
              <FileDown size={16} />
              Parent PDF
            </a>
            <a href={pdfUrl("full")} target="_blank" rel="noopener noreferrer" className={BUTTON}>
              <FileSearch size={16} />
              Full PDF with evidence
            </a>
            <button onClick={onResendTelegram} disabled={telegramSending} className={BUTTON}>
              <Send size={16} className={telegramSending ? "animate-pulse" : ""} />
              {telegramSending
                ? "Sending…"
                : telegramSent
                  ? "Sent to Telegram ✓"
                  : "Resend to Telegram"}
            </button>
          </>
        ) : (
          hasReport && (
            <>
              <label className="block">
                <span className="text-xs font-semibold tracking-widest uppercase text-[#444651]">
                  Approved by
                </span>
                <input
                  value={approvedBy}
                  onChange={(e) => onApprovedByChange(e.target.value)}
                  placeholder="Your name"
                  className="mt-1 w-full p-2 border border-[#c5c5d3] rounded-lg text-sm bg-[#f6fafe] focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] outline-none"
                />
              </label>
              <button onClick={onSave} disabled={!dirty || saving} className={BUTTON}>
                <Save size={16} />
                {saving ? "Saving…" : dirty ? "Save draft" : "Draft saved"}
              </button>
              <a
                href={dirty ? undefined : pdfUrl("full")}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={dirty}
                title={dirty ? "Save the draft first" : "Preview the PDF (marked as draft)"}
                className={`${BUTTON} ${dirty ? "pointer-events-none opacity-50" : ""}`}
              >
                <FileSearch size={16} />
                Preview PDF
              </a>
              <button
                onClick={onApprove}
                disabled={saving || !approvedBy.trim()}
                title={approvedBy.trim() ? undefined : "Enter your name to approve"}
                className="w-full bg-[#00236f] hover:bg-[#264191] text-white text-xs font-semibold py-3 rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                Review and Approve
              </button>
            </>
          )
        )}
      </div>
    </div>
  )
}
