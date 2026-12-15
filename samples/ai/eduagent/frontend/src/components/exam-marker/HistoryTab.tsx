// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import React, { useState } from "react"
import { jsPDF } from "jspdf"
import {
  Download,
  Trash2,
  FileText,
  Calendar,
  AlertCircle,
  Loader2,
} from "lucide-react"
import type { LLMResultEntry, SavedRecord } from "../../lib/ai-exam-marking/types"
import { getRecordTotal } from "./utils"
import { Modal } from "./Modal"

interface HistoryTabProps {
  records: SavedRecord[]
  setRecords: React.Dispatch<React.SetStateAction<SavedRecord[]>>
  recordsLoading: boolean
}

export function HistoryTab({ records, setRecords, recordsLoading }: HistoryTabProps) {
  const [selectedRecord, setSelectedRecord] = useState<SavedRecord | null>(null)

  const exportRecordPDF = (record: SavedRecord) => {
    const doc = new jsPDF()
    const margin = 14
    const maxWidth = doc.internal.pageSize.getWidth() - margin * 2
    let y = 20
    const addText = (text: string, size = 10, bold = false) => {
      doc.setFontSize(size)
      doc.setFont("helvetica", bold ? "bold" : "normal")
      const lines = doc.splitTextToSize(text, maxWidth)
      for (const line of lines) {
        if (y > 275) {
          doc.addPage()
          y = 20
        }
        doc.text(line, margin, y)
        y += size * 0.5
      }
      y += 2
    }
    addText(
      `Exam Report — ${record.studentName ?? record.studentId ?? "Unknown"}`,
      16,
      true,
    )
    addText(`Date: ${new Date(record.timestamp).toLocaleString()}`, 9)
    y += 4
    for (const r of record.llmResult.response) {
      addText(`Q${r.questionNumber} — ${r.marksAwardedOverMaxMarks}`, 11, true)
      addText(`Answer: ${r.extractedAnswer}`, 9)
      addText(`Feedback: ${r.feedback}`, 9)
      if (r.humanReview) addText("⚠ Flagged for human review", 9)
      y += 2
    }
    if (record.ocrResult.imagePreview?.startsWith("data:image")) {
      try {
        doc.addPage()
        y = 20
        addText("Annotated Image", 13, true)
        const props = doc.getImageProperties(record.ocrResult.imagePreview)
        const w = maxWidth
        const h = (props.height / props.width) * w
        doc.addImage(
          record.ocrResult.imagePreview,
          "PNG",
          margin,
          y,
          w,
          Math.min(h, 200),
        )
      } catch {
        /* skip */
      }
    }
    doc.save(`report-${record.studentId ?? record.id}.pdf`)
  }

  return (
    <>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-[#171c1f]">
            Grading History ({records.length})
          </h3>
          {records.length > 0 && (
            <div className="flex items-center gap-3">
              <button
                onClick={() => records.forEach(exportRecordPDF)}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-[#f5f5fa] text-[#444651] hover:bg-[#eaeef2] transition-colors"
              >
                <Download size={12} /> Export All
              </button>
              <button
                onClick={() => {
                  if (confirm("Delete all records? This cannot be undone.")) {
                    if (confirm("Are you absolutely sure?")) {
                      Promise.all(
                        records.map((r) =>
                          fetch(`/api/exam-records/${r.id}`, { method: "DELETE" }).catch(() => {}),
                        ),
                      ).catch(() => {})
                      setRecords([])
                    }
                  }
                }}
                className="text-xs text-red-400 hover:text-red-600 transition-colors"
              >
                Delete All
              </button>
            </div>
          )}
        </div>

        {recordsLoading ? (
          <div className="bg-white/80 rounded-2xl p-8 text-center border border-[#eaeef2]">
            <Loader2 size={24} className="mx-auto mb-2 text-[#94a3b8] animate-spin" />
            <p className="text-sm text-[#64748b]">Loading records…</p>
          </div>
        ) : records.length === 0 ? (
          <div className="bg-white/80 rounded-2xl p-8 text-center border border-[#eaeef2]">
            <FileText size={32} className="mx-auto mb-2 text-[#94a3b8]" />
            <p className="text-sm text-[#64748b]">
              No records yet. Grade some exams to see history.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {records.map((record) => {
              const total = getRecordTotal(record)
              const pct = total ? Math.round((total[0] / total[1]) * 100) : null
              return (
                <div
                  key={record.id}
                  className="bg-white/80 rounded-2xl p-4 shadow-sm border border-[#eaeef2] cursor-pointer hover:border-[#4f5bd5] transition-colors"
                  onClick={() => setSelectedRecord(record)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      {record.ocrResult.imagePreview?.startsWith("data:image") && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={record.ocrResult.imagePreview}
                          alt="annotated"
                          className="w-12 h-12 object-cover rounded-lg border border-[#eaeef2] shrink-0"
                        />
                      )}
                      <div>
                        <p className="text-sm font-semibold text-[#171c1f]">
                          {record.studentName || "Unknown Student"}
                        </p>
                        <p className="text-xs text-[#64748b] flex items-center gap-1 mt-0.5">
                          <Calendar size={10} />{" "}
                          {new Date(record.timestamp).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {pct !== null && (
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded-full ${pct >= 50 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"}`}
                        >
                          {pct}%
                        </span>
                      )}
                      {total && (
                        <span className="text-sm font-bold text-[#171c1f]">
                          {total[0]}/{total[1]}
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          exportRecordPDF(record)
                        }}
                        className="text-[#94a3b8] hover:text-[#171c1f] transition-colors"
                      >
                        <Download size={14} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          if (confirm("Delete this record?")) {
                            fetch(`/api/exam-records/${record.id}`, { method: "DELETE" }).catch(() => {})
                            setRecords((p) => p.filter((r) => r.id !== record.id))
                            if (selectedRecord?.id === record.id)
                              setSelectedRecord(null)
                          }
                        }}
                        className="text-[#94a3b8] hover:text-red-500 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Record Detail Modal */}
      {selectedRecord && (
        <Modal
          open={!!selectedRecord}
          onClose={() => setSelectedRecord(null)}
          title={`Record — ${selectedRecord.studentName || selectedRecord.studentId || "Unknown"}`}
        >
          <div className="space-y-4">
            <div className="text-xs text-[#64748b] flex items-center gap-1">
              <Calendar size={11} />{" "}
              {new Date(selectedRecord.timestamp).toLocaleString()}
            </div>
            {selectedRecord.ocrResult.imagePreview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={selectedRecord.ocrResult.imagePreview}
                alt="annotated"
                className="w-full rounded-lg border border-[#eaeef2]"
              />
            )}
            {selectedRecord.dataEntries.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-[#171c1f] mb-2">
                  Marking Scheme
                </h4>
                <div className="space-y-2">
                  {selectedRecord.dataEntries.map((e, idx) => (
                    <div key={idx} className="p-3 rounded-lg bg-[#f5f5fa]">
                      <p className="text-xs font-semibold text-[#4f5bd5]">
                        Q{e.number}{" "}
                        <span className="text-[#64748b] font-normal">
                          · {e.marks} marks
                        </span>
                      </p>
                      <p className="text-xs text-[#171c1f] mt-0.5">
                        {e.question}
                      </p>
                      <p className="text-xs text-[#64748b] mt-1 whitespace-pre-wrap">
                        {e.scheme}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {selectedRecord.ocrResult.text && (
              <div>
                <h4 className="text-xs font-semibold text-[#171c1f] mb-2">
                  OCR Extracted Text
                </h4>
                <pre className="p-3 rounded-lg bg-[#f5f5fa] text-xs text-[#444651] whitespace-pre-wrap break-words max-h-56 overflow-auto">
                  {selectedRecord.ocrResult.text}
                </pre>
              </div>
            )}
            {selectedRecord.llmResult.response.map((r: LLMResultEntry) => (
              <div key={r.questionNumber} className="p-3 rounded-lg bg-[#f5f5fa]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-[#4f5bd5]">
                    Q{r.questionNumber}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#171c1f]">
                      {r.marksAwardedOverMaxMarks}
                    </span>
                    {r.humanReview && (
                      <span className="text-xs text-amber-600 flex items-center gap-1">
                        <AlertCircle size={11} /> Review
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-[#444651]">
                  <span className="font-medium">Answer:</span>{" "}
                  {r.extractedAnswer}
                </p>
                <p className="text-xs text-[#64748b] mt-0.5">
                  <span className="font-medium text-[#444651]">Feedback:</span>{" "}
                  {r.feedback}
                </p>
              </div>
            ))}
            <div className="flex justify-end">
              <button
                onClick={() => exportRecordPDF(selectedRecord)}
                className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors"
              >
                <Download size={14} /> Export PDF
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
