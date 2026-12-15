// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, useEffect } from "react"
import {
  parseAttendanceCSV,
  saveAttendanceDay,
  parseStandardRecordsCSV,
  saveStandardRecords,
  loadUploadLog,
  prependUploadLog,
  type UploadLogEntry,
} from "../lib/studentStorage"
import AttendanceUploadCard from "./upload/AttendanceUploadCard"
import { formatDateTime } from "./upload/helpers"
import MasteryUploadCard from "./upload/MasteryUploadCard"
import UploadsLogTable from "./upload/UploadsLogTable"
import { localDateStr } from "./attendance/helpers"

export default function DataHubView() {
  const [attendanceDate, setAttendanceDate] = useState(localDateStr())
  const [logs, setLogs] = useState<UploadLogEntry[]>([])

  useEffect(() => {
    loadUploadLog().then(setLogs)
  }, [])

  const handleMasteryUpload = (file: File) => {
    const reader = new FileReader()
    reader.onload = async (e) => {
      const text = e.target?.result as string
      const records = parseStandardRecordsCSV(text)
      const now = new Date()
      if (records.length === 0) {
        await prependUploadLog({
          fileName: file.name,
          type: "Mastery",
          displayDateTime: formatDateTime(now),
          status: "Flagged",
          recordCount: 0,
          flagDetail: "No valid records",
          isFlagged: true,
        })
      } else {
        await saveStandardRecords(records)
        await prependUploadLog({
          fileName: file.name,
          type: "Mastery",
          displayDateTime: formatDateTime(now),
          status: "Success",
          recordCount: records.length,
        })
      }
      loadUploadLog().then(setLogs)
    }
    reader.readAsText(file)
  }

  const handleAttendanceUpload = (file: File) => {
    const reader = new FileReader()
    reader.onload = async (e) => {
      const text = e.target?.result as string
      const records = parseAttendanceCSV(text)
      const now = new Date()
      if (records.length === 0) {
        await prependUploadLog({
          fileName: file.name,
          type: "Attendance",
          displayDateTime: formatDateTime(now),
          attendanceDate,
          status: "Flagged",
          recordCount: 0,
          flagDetail: "No valid records",
          isFlagged: true,
        })
      } else {
        await saveAttendanceDay(attendanceDate, records)
        await prependUploadLog({
          fileName: file.name,
          type: "Attendance",
          displayDateTime: formatDateTime(now),
          attendanceDate,
          status: "Success",
          recordCount: records.length,
        })
      }
      loadUploadLog().then(setLogs)
    }
    reader.readAsText(file)
  }

  return (
    <div className="p-6 flex-1 flex flex-col gap-6 max-w-7xl mx-auto w-full">
      {/* Page Header */}
      <div>
        <h2 className="text-2xl font-bold text-[#171c1f] mb-1">Data Hub</h2>
        <p className="text-base text-[#444651]">
          Upload attendance and mastery records, and export them for school files.
        </p>
      </div>

      {/* Upload Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <AttendanceUploadCard
          attendanceDate={attendanceDate}
          onAttendanceDateChange={setAttendanceDate}
          onUpload={handleAttendanceUpload}
        />
        <MasteryUploadCard onUpload={handleMasteryUpload} />
      </div>

      {/* Recent Uploads Log */}
      <UploadsLogTable logs={logs} onLogsChange={setLogs} />
    </div>
  )
}
