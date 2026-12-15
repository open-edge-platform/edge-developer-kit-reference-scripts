// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import dynamic from "next/dynamic"
import type { Student } from "../../lib/studentStorage"
import type { View } from "./types"

function ViewLoading() {
  return (
    <div className="p-6 flex-1 flex items-center justify-center text-sm text-[#757682]">
      Loading…
    </div>
  )
}

const AttendanceRegister = dynamic(() => import("../attendance/AttendanceRegister"), {
  loading: ViewLoading,
})
const DashboardView = dynamic(() => import("../dashboard"), {
  loading: ViewLoading,
})
const StudentsView = dynamic(() => import("../studentRoster"), {
  loading: ViewLoading,
})
const StudentProfileView = dynamic(() => import("../studentProfile"), {
  loading: ViewLoading,
})
const BehavioralView = dynamic(() => import("../behavioral"), {
  loading: ViewLoading,
})
const DataHubView = dynamic(() => import("../upload"), {
  loading: ViewLoading,
})
const AttendanceView = dynamic(() => import("../attendance"), {
  loading: ViewLoading,
})
const MasteryView = dynamic(() => import("../mastery"), {
  loading: ViewLoading,
})
const ExamMarkerView = dynamic(() => import("../examMarker"), {
  loading: ViewLoading,
})
const ReportView = dynamic(() => import("../report"), {
  loading: ViewLoading,
})
const ChatbotView = dynamic(() => import("../chatbot"), {
  loading: ViewLoading,
})
const AssistantsView = dynamic(() => import("../assistants"), {
  loading: ViewLoading,
})
const AddStudentForm = dynamic(() => import("../form"), {
  loading: ViewLoading,
})

export default function MainContent({
  view,
  activeStudent,
  editingStudent,
  reportStudentId,
  onEditFromProfile,
  onCloseProfile,
  onNavigate,
  onOpenStudent,
  onGenerateReport,
  onAddStudent,
  onEditStudent,
  onBackToStudents,
  onBackFromEdit,
}: {
  view: View
  activeStudent: { id: string; name: string } | undefined
  editingStudent: Student | null
  reportStudentId?: string
  onEditFromProfile: (s: Student) => void
  onCloseProfile: () => void
  onNavigate: (v: View) => void
  onOpenStudent: (s: { id: string; name: string }) => void
  onGenerateReport: (s: { id: string; name: string }) => void
  onAddStudent: () => void
  onEditStudent: (s: Student) => void
  onBackToStudents: () => void
  onBackFromEdit: () => void
}) {
  if (activeStudent) {
    return (
      <StudentProfileView
        student={activeStudent}
        onEdit={onEditFromProfile}
        onBack={onCloseProfile}
        backLabel={view === "students" ? "Back to students" : "Back"}
      />
    )
  }

  return (
    <>
      {view === "dashboard" && (
        <DashboardView
          onNavigate={onNavigate}
          onOpenStudent={onOpenStudent}
          onGenerateReport={onGenerateReport}
        />
      )}
      {view === "students" && (
        <StudentsView
          onAddStudent={onAddStudent}
          onOpenStudent={onOpenStudent}
          onEditStudent={onEditStudent}
        />
      )}
      {view === "data-hub" && <DataHubView />}
      {view === "attendance" && (
        <AttendanceView onTakeAttendance={() => onNavigate("take-attendance")} />
      )}
      {view === "take-attendance" && (
        <AttendanceRegister onBack={() => onNavigate("attendance")} />
      )}
      {view === "behavioral" && <BehavioralView />}
      {view === "mastery" && <MasteryView />}
      {view === "exam-marker" && <ExamMarkerView />}
      {view === "reports" && <ReportView initialStudentId={reportStudentId} />}
      {view === "chatbot" && <ChatbotView />}
      {view === "assistants" && (
        <AssistantsView
          onNavigate={onNavigate}
          onOpenStudent={onOpenStudent}
          onGenerateReport={onGenerateReport}
        />
      )}
      {view === "add-student" && <AddStudentForm onBack={onBackToStudents} />}
      {view === "edit-student" && editingStudent && (
        <AddStudentForm initialStudent={editingStudent} onBack={onBackFromEdit} />
      )}
    </>
  )
}
