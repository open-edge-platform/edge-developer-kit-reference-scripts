// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import fs from "fs"
import path from "path"
import { randomBytes } from "crypto"
import { fileURLToPath } from "url"
import { buildConfig } from "payload"
import { sqliteAdapter } from "@payloadcms/db-sqlite"
import type { CollectionConfig, GlobalConfig } from "payload"
import { migrations } from "./migrations"

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

// Without PAYLOAD_SECRET, use a random secret generated once and kept in a gitignored file.
function resolveSecret(): string {
  const fromEnv = process.env.PAYLOAD_SECRET
  if (fromEnv) return fromEnv
  const file = path.join(process.cwd(), ".env.payload-secret")
  try {
    const saved = fs.readFileSync(file, "utf8").trim()
    if (saved) return saved
  } catch {
    /* not created yet */
  }
  const generated = randomBytes(32).toString("hex")
  fs.writeFileSync(file, generated, { mode: 0o600 })
  return generated
}

// ─── Collections ──────────────────────────────────────────────────────────────

const Users: CollectionConfig = {
  slug: "users",
  auth: true,
  admin: { useAsTitle: "email" },
  access: {
    read: () => true,
    create: () => true,
    update: () => true,
    delete: () => true,
    // Only admin-role users can access the Payload admin panel (/admin)
    admin: ({ req: { user } }) => (user as { role?: string } | null)?.role === "admin",
  },
  fields: [
    { name: "name", type: "text" },
    {
      name: "role",
      type: "select",
      defaultValue: "teacher",
      options: [
        { label: "Admin", value: "admin" },
        { label: "Teacher", value: "teacher" },
      ],
    },
  ],
}

const Students: CollectionConfig = {
  slug: "students",
  admin: { useAsTitle: "fullName" },
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "fullName", type: "text", required: true },
    { name: "gender", type: "text" },
    { name: "dob", type: "text" },
    { name: "grade", type: "text" },
    { name: "classSection", type: "text" },
    { name: "enrollmentDate", type: "text" },
    { name: "guardianName", type: "text" },
    { name: "contactNumber", type: "text" },
    { name: "contactEmail", type: "text" },
  ],
}

const Attendance: CollectionConfig = {
  slug: "attendance",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "fullName", type: "text" },
    { name: "dateStr", type: "text", required: true },
    {
      name: "status",
      type: "select",
      options: [
        { label: "Present", value: "Present" },
        { label: "Late", value: "Late" },
        { label: "Late With Excuse", value: "Late With Excuse" },
        { label: "Absence With Excuse", value: "Absence With Excuse" },
        { label: "Absent", value: "Absent" },
      ],
    },
    { name: "excuseReason", type: "text" },
  ],
}

const Behavioral: CollectionConfig = {
  slug: "behavioral",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "weekKey", type: "text", required: true },
    { name: "participation", type: "number" },
    { name: "collaboration", type: "number" },
    { name: "discipline", type: "number" },
    { name: "responsibility", type: "number" },
  ],
}

const MasteryAssessments: CollectionConfig = {
  slug: "mastery-assessments",
  admin: { useAsTitle: "fullName" },
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "fullName", type: "text" },
    { name: "subject", type: "text" },
    { name: "term", type: "text" },
    { name: "examGrade", type: "text" },
    { name: "overallLevel", type: "text" },
  ],
}

const StandardRecords: CollectionConfig = {
  slug: "standard-records",
  admin: { useAsTitle: "fullName" },
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "fullName", type: "text" },
    { name: "subject", type: "text" },
    { name: "term", type: "text" },
    { name: "examGrade", type: "text" },
    { name: "achievedLevel", type: "text" },
    { name: "standardCode", type: "text" },
    { name: "description", type: "text" },
    {
      name: "status",
      type: "select",
      options: [
        { label: "Achieved", value: "Achieved" },
        { label: "Not Achieved", value: "Not Achieved" },
      ],
    },
  ],
}

const UploadLog: CollectionConfig = {
  slug: "upload-log",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "fileName", type: "text" },
    { name: "type", type: "select", options: ["Attendance", "Mastery"] },
    { name: "displayDateTime", type: "text" },
    { name: "attendanceDate", type: "text" },
    { name: "status", type: "select", options: ["Success", "Flagged"] },
    { name: "recordCount", type: "number" },
    { name: "flagDetail", type: "text" },
    { name: "isFlagged", type: "checkbox" },
  ],
}

const Observations: CollectionConfig = {
  slug: "observations",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "date", type: "text" },
    { name: "note", type: "textarea" },
  ],
}

const AttendanceInsights: CollectionConfig = {
  slug: "attendance-insights",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "type", type: "text" },       // "class" | "student"
    { name: "studentId", type: "text" },  // empty string for class-level insights
    { name: "insight", type: "textarea" },
    { name: "generatedAt", type: "text" },
  ],
}

const BehavioralInsights: CollectionConfig = {
  slug: "behavioral-insights",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "type", type: "text" },       // "class" | "student"
    { name: "studentId", type: "text" },  // empty string for class-level insights
    { name: "insight", type: "textarea" },
    { name: "generatedAt", type: "text" },
  ],
}

const MasteryInsights: CollectionConfig = {
  slug: "mastery-insights",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "type", type: "text" },       // "class" | "student"
    { name: "studentId", type: "text" },  // empty string for class-level insights
    { name: "insight", type: "textarea" },
    { name: "generatedAt", type: "text" },
  ],
}

const CorrelationInsights: CollectionConfig = {
  slug: "correlation-insights",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "insight", type: "textarea" },
    { name: "generatedAt", type: "text" },
  ],
}

const CurriculumStandards: CollectionConfig = {
  slug: "curriculum-standards",
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "standardCode", type: "text", required: true },
    { name: "description", type: "text" },
    { name: "level", type: "text" },
    { name: "subject", type: "text" },  // empty = general standards shared by subjects without their own
  ],
}

const Reports: CollectionConfig = {
  slug: "reports",
  admin: { useAsTitle: "studentName" },
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "studentId", type: "text", required: true },
    { name: "studentName", type: "text" },
    { name: "grade", type: "text" },
    { name: "classSection", type: "text" },
    { name: "generatedAt", type: "text" },
    { name: "approvedAt", type: "text" },  // null until teacher approves
    {
      name: "status",
      type: "select",
      defaultValue: "pending",
      options: [
        { label: "Pending Review", value: "pending" },
        { label: "Approved", value: "approved" },
      ],
    },
    { name: "summaryText", type: "textarea" },  // plain-text teacher view
    { name: "teacherNotes", type: "textarea" },
    { name: "attendanceRate", type: "number" },
    { name: "behaviorAvg", type: "number" },
    { name: "masteryLevel", type: "text" },
    // Evidence: the data snapshot the report is based on, frozen at generation
    { name: "evidence", type: "json" },
    { name: "evidenceHash", type: "text" },      // SHA-256 of the snapshot
    { name: "periodFrom", type: "text" },
    { name: "periodTo", type: "text" },
    { name: "model", type: "text" },
    // Original AI wording (kept for audit) and the teacher-edited parent + teacher views
    { name: "aiDraft", type: "json" },
    { name: "content", type: "json" },
    { name: "language", type: "text" },
    { name: "approvedBy", type: "text" },
    { name: "approvalHash", type: "text" },      // SHA-256 over snapshot + approved content
    { name: "approvedWithIssues", type: "number" }, // unresolved check errors the teacher accepted
  ],
}

// Stores each graded exam record from the AI Exam Marker.
// llmResult and dataEntries are stored as JSON text to avoid
// deeply-nested schemas in SQLite.
const ExamRecords: CollectionConfig = {
  slug: "exam-records",
  admin: { useAsTitle: "studentName" },
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "recordId", type: "text", required: true },   // client-generated UUID
    { name: "timestamp", type: "text", required: true },
    { name: "studentName", type: "text" },
    { name: "studentId", type: "text" },
    { name: "dataEntriesJson", type: "textarea" },         // JSON: DataEntry[]
    { name: "ocrText", type: "textarea" },
    // maxLength raised above Payload's 40,000-char default since these hold base64 images
    { name: "ocrImagePreview", type: "textarea", maxLength: 20_000_000 },
    { name: "ocrOverlayImage", type: "textarea", maxLength: 20_000_000 },
    { name: "llmResultJson", type: "textarea" },           // JSON: {prompt,response}
  ],
}

// Reusable marking schemes (per test paper / subject) for the AI Exam Marker.
const MarkingSchemes: CollectionConfig = {
  slug: "marking-schemes",
  admin: { useAsTitle: "name" },
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    { name: "name", type: "text", required: true },
    { name: "subject", type: "text" },
    { name: "entriesJson", type: "textarea", maxLength: 5_000_000 }, // JSON: DataEntry[] (incl. bounding boxes)
  ],
}

// Work done by the workflow assistants; "needs_review" items form the teacher's review queue.
const AgentTasks: CollectionConfig = {
  slug: "agent-tasks",
  admin: { useAsTitle: "title" },
  access: { read: () => true, create: () => true, update: () => true, delete: () => true },
  fields: [
    {
      name: "agent",
      type: "select",
      required: true,
      options: ["insight", "report", "exam", "assistant"],
    },
    { name: "kind", type: "text", required: true },  // dedupe key, e.g. "insight:attendance:class"
    { name: "title", type: "text", required: true },
    { name: "summary", type: "textarea" },
    {
      name: "status",
      type: "select",
      required: true,
      defaultValue: "queued",
      options: ["queued", "running", "needs_review", "done", "failed", "dismissed"],
    },
    {
      name: "trigger",
      type: "select",
      defaultValue: "manual",
      options: ["upload", "save", "schedule", "manual"],
    },
    { name: "studentId", type: "text" },
    { name: "targetView", type: "text" },
    { name: "completedAt", type: "text" },
  ],
}

// Scheduler bookkeeping only; the assistants' settings live in the backend SKILL.md files.
const AssistantSettings: GlobalConfig = {
  slug: "assistant-settings",
  access: { read: () => true, update: () => true },
  fields: [
    { name: "lastScheduledRun", type: "text" },
    { name: "lastBriefingDate", type: "text" },
  ],
}

// ─── Config ───────────────────────────────────────────────────────────────────

export default buildConfig({
  secret: resolveSecret(),
  db: sqliteAdapter({
    client: {
      url: `file:./db.sqlite`,
    },
    // Dev mode creates / updates tables on startup; production applies the
    // bundled migrations on startup (create new ones with `npm run migrate:create`).
    push: true,
    prodMigrations: migrations,
  }),
  collections: [Users, Students, Attendance, Behavioral, MasteryAssessments, StandardRecords, UploadLog, Observations, CurriculumStandards, AttendanceInsights, BehavioralInsights, MasteryInsights, CorrelationInsights, Reports, ExamRecords, MarkingSchemes, AgentTasks],
  globals: [AssistantSettings],
  typescript: {
    outputFile: path.resolve(dirname, "payload-types.ts"),
  },
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
})
