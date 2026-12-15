// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useEffect, useRef, useState } from "react"
import { FileText, MoreVertical, Table2, Trash2 } from "lucide-react"
import { deleteUploadLogEntry, type UploadLogEntry } from "../../lib/studentStorage"
import UploadStatusBadge from "./UploadStatusBadge"

export default function UploadsLogTable({
  logs,
  onLogsChange,
}: {
  logs: UploadLogEntry[]
  onLogsChange: (logs: UploadLogEntry[]) => void
}) {
  const [openMenuId, setOpenMenuId] = useState<number | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (openMenuId === null) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node))
        setOpenMenuId(null)
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [openMenuId])

  return (
    <div className="bg-white border border-[#c5c5d3] rounded-xl shadow-sm flex flex-col">
      <div className="px-6 py-4 border-b border-[#c5c5d3] flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[#171c1f]">
          Recent Uploads Log
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#f0f4f8] border-b border-[#c5c5d3]">
              {[
                "File Name",
                "Type",
                "Date & Time",
                "Att. Date",
                "Status",
                "Actions",
              ].map((col) => (
                <th
                  key={col}
                  className={`py-3 px-6 text-xs font-semibold text-[#444651] uppercase tracking-wider ${col === "Actions" ? "text-right" : ""}`}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-sm">
            {logs.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="py-8 text-center text-sm text-[#444651]"
                >
                  No uploads yet. Upload a CSV file above to get started.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr
                  key={log.id}
                  className={`border-b border-[#c5c5d3] hover:bg-[#f0f4f8] transition-colors ${log.isFlagged ? "border-l-4 border-l-[#ba1a1a]" : ""}`}
                >
                  <td className="py-4 px-6">
                    <div className="flex items-center gap-3">
                      {log.type === "Attendance" ? (
                        <FileText
                          size={16}
                          className="text-[#444651] shrink-0"
                        />
                      ) : (
                        <Table2
                          size={16}
                          className="text-[#444651] shrink-0"
                        />
                      )}
                      <span className="text-[#171c1f] font-medium text-xs">
                        {log.fileName}
                      </span>
                    </div>
                  </td>
                  <td className="py-4 px-6 text-[#444651] text-xs">
                    {log.type}
                  </td>
                  <td className="py-4 px-6 text-[#444651] text-xs">
                    {log.displayDateTime}
                  </td>
                  <td className="py-4 px-6 text-[#444651] text-xs">
                    {log.attendanceDate ?? "—"}
                  </td>
                  <td className="py-4 px-6">
                    <UploadStatusBadge log={log} />
                  </td>
                  <td className="py-4 px-6 text-right">
                    <div
                      className="relative inline-block"
                      ref={openMenuId === log.id ? menuRef : undefined}
                    >
                      <button
                        onClick={() =>
                          setOpenMenuId((prev) =>
                            prev === log.id ? null : log.id,
                          )
                        }
                        className="text-[#444651] hover:text-[#00236f] p-1 rounded hover:bg-[#dfe3e7] transition-colors"
                      >
                        <MoreVertical size={16} />
                      </button>
                      {openMenuId === log.id && (
                        <div className="absolute right-0 top-full mt-1 z-30 bg-white border border-[#c5c5d3] rounded-lg shadow-lg py-1 w-36">
                          <button
                            onClick={async () => {
                              setOpenMenuId(null)
                              await deleteUploadLogEntry(log.id)
                              onLogsChange(logs.filter((l) => l.id !== log.id))
                            }}
                            className="flex items-center gap-2 w-full px-3 py-2 text-xs text-[#ba1a1a] hover:bg-[#ffdad6] transition-colors"
                          >
                            <Trash2 size={13} />
                            Delete Entry
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
