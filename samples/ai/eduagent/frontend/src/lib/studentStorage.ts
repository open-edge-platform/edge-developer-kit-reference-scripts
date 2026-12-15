// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { safeSegment } from "./safeUrl"

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Student {
  id: string          // our custom "STU-XXXX" id
  fullName: string
  gender: string
  dob: string
  grade: string
  classSection: string
  enrollmentDate: string
  guardianName: string
  contactNumber: string
  contactEmail: string
}

// ─── Student CRUD ─────────────────────────────────────────────────────────────

function generateId(existing: Student[]): string {
  const nums = existing.map((s) => {
    const m = s.id.replace(/\D/g, "")
    return m ? parseInt(m, 10) : 0
  })
  const max = nums.length > 0 ? Math.max(...nums) : 8900
  return `STU-${String(max + 1).padStart(4, "0")}`
}

/** Students in the current class (or everyone when no class is selected). */
export async function loadStudents(): Promise<Student[]> {
  return fetchStudents()
}

/** Every student regardless of the selected class (e.g. for ID generation). */
export async function loadAllStudents(): Promise<Student[]> {
  return fetchStudents()
}

async function fetchStudents(): Promise<Student[]> {
  const res = await fetch("/api/students")
  if (!res.ok) return []
  const docs = await res.json() as Record<string, unknown>[]
  return docs.map((d) => ({
    id: String(d.studentId ?? ""),
    fullName: String(d.fullName ?? ""),
    gender: String(d.gender ?? ""),
    dob: String(d.dob ?? ""),
    grade: String(d.grade ?? ""),
    classSection: String(d.classSection ?? ""),
    enrollmentDate: String(d.enrollmentDate ?? ""),
    guardianName: String(d.guardianName ?? ""),
    contactNumber: String(d.contactNumber ?? ""),
    contactEmail: String(d.contactEmail ?? ""),
  }))
}

export async function addStudent(
  data: Omit<Student, "id"> & { id?: string },
): Promise<Student> {
  const existing = await loadAllStudents()
  const studentId = data.id?.trim() ? data.id.trim() : generateId(existing)
  await fetch("/api/students", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, studentId }),
  })
  return { ...data, id: studentId }
}

export async function bulkAddStudents(
  rows: (Omit<Student, "id"> & { id?: string })[],
): Promise<Student[]> {
  const existing = await loadAllStudents()
  const added: Student[] = []
  let pool = [...existing]
  for (const row of rows) {
    const studentId = row.id?.trim() ? row.id.trim() : generateId(pool)
    const student: Student = { ...row, id: studentId }
    await fetch("/api/students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...row, studentId }),
    })
    added.push(student)
    pool = [...pool, student]
  }
  return added
}

export async function updateStudent(
  id: string,
  data: Partial<Omit<Student, "id">>,
): Promise<void> {
  await fetch(
    new Request(`/api/students/${safeSegment(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  )
}

export async function deleteStudent(id: string): Promise<void> {
  const res = await fetch(new Request(`/api/students/${safeSegment(id)}`, { method: "DELETE" }))
  if (!res.ok) throw new Error(`Failed to delete student (${res.status})`)
}

// ─── CSV parsing (pure, sync) ─────────────────────────────────────────────────

function splitCSVLine(line: string): string[] {
  const result: string[] = []
  let current = ""
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++ }
      else inQuotes = !inQuotes
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim()); current = ""
    } else {
      current += ch
    }
  }
  result.push(current.trim())
  return result
}

const normalise = (s: string) =>
  s.trim().replace(/^"|"$/g, "").toLowerCase().replace(/[\s_\-/]+/g, "")

export function parseCSV(
  text: string,
): (Omit<Student, "id"> & { id?: string })[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const headers = splitCSVLine(lines[0]).map(normalise)
  const get = (row: Record<string, string>, ...keys: string[]) =>
    keys.map((k) => row[k]).find((v) => v) ?? ""
  const result: (Omit<Student, "id"> & { id?: string })[] = []
  for (let i = 1; i < lines.length; i++) {
    const values = splitCSVLine(lines[i])
    const row: Record<string, string> = {}
    headers.forEach((h, idx) => { row[h] = values[idx] ?? "" })
    result.push({
      id: get(row, "studentid", "id") || undefined,
      fullName: get(row, "fullname", "name", "studentname"),
      gender: get(row, "gender", "sex"),
      dob: get(row, "dob", "dateofbirth", "birthdate"),
      grade: get(row, "grade", "gradestandard", "year"),
      classSection: get(row, "classsection", "section", "class"),
      enrollmentDate: get(row, "enrollmentdate", "enrolldate", "startdate"),
      guardianName: get(row, "guardianname", "parentname", "parent", "guardian"),
      contactNumber: get(row, "contactnumber", "phone", "mobile", "tel"),
      contactEmail: get(row, "contactemail", "email"),
    })
  }
  return result
}

// ─── Attendance ───────────────────────────────────────────────────────────────

export type AttendanceRawStatus =
  | "Present" | "Late" | "Late With Excuse" | "Absence With Excuse" | "Absent"

export interface AttendanceRecord {
  studentId: string
  fullName: string
  status: AttendanceRawStatus
  excuseReason: string
}

export type AttendanceStore = Record<string, AttendanceRecord[]>

export async function loadAttendanceStore(): Promise<AttendanceStore> {
  const res = await fetch("/api/attendance")
  if (!res.ok) return {}
  return res.json()
}

export async function saveAttendanceDay(
  dateStr: string,
  records: AttendanceRecord[],
): Promise<void> {
  const res = await fetch("/api/attendance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dateStr, records }),
  })
  if (!res.ok) throw new Error("Failed to save attendance")
}

const VALID_ATT_STATUSES = new Set<string>([
  "Present", "Late", "Late With Excuse", "Absence With Excuse", "Absent",
])

export function parseAttendanceCSV(text: string): AttendanceRecord[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const headers = splitCSVLine(lines[0]).map(normalise)
  const result: AttendanceRecord[] = []
  for (let i = 1; i < lines.length; i++) {
    const values = splitCSVLine(lines[i])
    const row: Record<string, string> = {}
    headers.forEach((h, idx) => { row[h] = values[idx] ?? "" })
    const studentId = row["studentid"] || row["id"] || ""
    if (!studentId) continue
    const rawStatus = row["status"] ?? "Present"
    const status: AttendanceRawStatus = VALID_ATT_STATUSES.has(rawStatus)
      ? (rawStatus as AttendanceRawStatus) : "Present"
    result.push({
      studentId,
      fullName: row["fullname"] || row["name"] || studentId,
      status,
      excuseReason: row["excusereason"] || row["reason"] || "",
    })
  }
  return result
}

// ─── Behavioral ───────────────────────────────────────────────────────────────

export interface BehavioralRatings {
  participation: number
  collaboration: number
  discipline: number
  responsibility: number
}

export async function loadAllWeeklyRatings(): Promise<
  Record<string, Record<string, BehavioralRatings>>
> {
  const res = await fetch("/api/behavioral")
  if (!res.ok) return {}
  return res.json()
}

export async function loadWeekRatings(
  weekKey: string,
): Promise<Record<string, BehavioralRatings>> {
  const all = await loadAllWeeklyRatings()
  return all[weekKey] ?? {}
}

export async function saveWeekRatings(
  weekKey: string,
  ratingsMap: Record<string, BehavioralRatings>,
): Promise<void> {
  await fetch("/api/behavioral", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ weekKey, ratingsMap }),
  })
}

// ─── Mastery ──────────────────────────────────────────────────────────────────

/**
 * Mastery assessment record.
 * One entry per student × subject × term. The teacher assigns the holistic
 * level based on behavior, attendance AND academic performance.
 * Stored in the `mastery-assessments` collection.
 */
export interface MasteryAssessment {
  studentId: string
  fullName: string
  subject: string
  term: string            // "Term 1" | "Term 2"
  examGrade: string
  overallLevel: string    // Holistic mastery level (L1–L6)
}

/**
 * Subject standard mastery record — teacher reference only.
 * One entry per student × subject × term × standard code.
 * Indicates which curriculum standards the student has covered.
 * Stored in the `standard-records` collection.
 */
export interface StandardRecord {
  studentId: string
  fullName: string
  subject: string
  term: string
  examGrade: string
  achievedLevel: string
  standardCode: string
  description: string
  status: "Achieved" | "Not Achieved"  // Per-standard subject mastery
}

export interface CurriculumStandard {
  standardCode: string
  description: string
  level: string
  /** Empty/absent = general standards, used by subjects without their own list */
  subject?: string
  /** "custom" = edited in the app (database); "config" = from config/subjects.yml */
  source?: "config" | "custom"
}

/** Orders standard codes naturally, so "1.2.1" < "1.10.1". */
export const compareStandardCodes = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })

/** A subject's own standards if it has any, otherwise the general (subject-less) ones, ordered by code. */
export function standardsForSubject(
  standards: CurriculumStandard[],
  subject: string,
): CurriculumStandard[] {
  const own = standards.filter((s) => s.subject && s.subject === subject)
  const picked = own.length > 0 ? own : standards.filter((s) => !s.subject)
  return [...picked].sort((a, b) => compareStandardCodes(a.standardCode, b.standardCode))
}

/** Replaces the custom standards of one subject; an empty list reverts it to the general ones. */
export async function saveSubjectStandards(
  subject: string,
  standards: CurriculumStandard[],
): Promise<void> {
  const res = await fetch("/api/curriculum-standards", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject, standards }),
  })
  if (!res.ok) throw new Error("Failed to save standards")
}

export type MasteryStatus = "Mastered" | "Not Yet Achieved" | "Next Target"

export interface StandardMasteryItem {
  standardCode: string
  description: string
  requiredLevel: string
  masteryStatus: MasteryStatus
}

export interface StudentMasteryResult {
  studentId: string
  fullName: string
  subject: string
  examGrade: string
  achievedLevel: string
  achievedLevelNum: number
  standardItems: StandardMasteryItem[]
  masteredCount: number
  totalCount: number
  nextTarget: StandardMasteryItem | null
}

export async function loadStandardRecords(): Promise<StandardRecord[]> {
  const res = await fetch("/api/standard-records")
  if (!res.ok) return []
  return res.json()
}

export async function saveStandardRecords(records: StandardRecord[]): Promise<void> {
  await fetch("/api/standard-records", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(records),
  })
}

export async function loadMasteryAssessments(): Promise<MasteryAssessment[]> {
  const res = await fetch("/api/mastery-assessments")
  if (!res.ok) return []
  return res.json()
}

export async function saveMasteryAssessments(assessments: MasteryAssessment[]): Promise<void> {
  const res = await fetch("/api/mastery-assessments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(assessments),
  })
  if (!res.ok) throw new Error("Failed to save mastery assessments")
}

export async function loadCurriculumStandards(): Promise<CurriculumStandard[]> {
  const res = await fetch("/api/curriculum-standards")
  if (!res.ok) return []
  return res.json()
}

export function parseStandardRecordsCSV(text: string): StandardRecord[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const headers = splitCSVLine(lines[0]).map(normalise)
  const result: StandardRecord[] = []
  for (let i = 1; i < lines.length; i++) {
    const values = splitCSVLine(lines[i])
    const row: Record<string, string> = {}
    headers.forEach((h, idx) => { row[h] = values[idx] ?? "" })
    const studentId = row["studentid"] || row["id"] || ""
    if (!studentId) continue
    result.push({
      studentId,
      fullName: row["fullname"] || row["name"] || studentId,
      subject: row["subject"] || "",
      term: row["term"] || "",
      examGrade: row["examgrade"] || row["grade"] || "",
      achievedLevel: row["achievedlevel"] || row["level"] || "L1",
      standardCode: row["standardcode"] || "",
      description: row["description"] || "",
      status: row["status"] === "Not Achieved" ? "Not Achieved" : "Achieved",
    })
  }
  return result
}

function parseLevelNum(level: string): number {
  const m = level.match(/\d+/)
  return m ? parseInt(m[0], 10) : 0
}

const termOf = (t?: string) => t || "Term 1"

/**
 * Per-standard mastery for each assessment. Where a teacher has ticked standards for the student's
 * subject and term (Subject Mastery data entry), those ticks decide what is mastered; otherwise
 * a standard counts as mastered when its required level is at or below the overall level.
 */
export function computeMastery(
  assessments: MasteryAssessment[],
  standards: CurriculumStandard[],
  records: StandardRecord[] = [],
): StudentMasteryResult[] {
  const results: StudentMasteryResult[] = []
  for (const assessment of assessments) {
    const achievedLevelNum = parseLevelNum(assessment.overallLevel)
    const ticked = records.filter(
      (r) =>
        r.studentId === assessment.studentId &&
        r.subject === assessment.subject &&
        termOf(r.term) === termOf(assessment.term),
    )
    const achievedCodes = new Set(
      ticked.filter((r) => r.status === "Achieved").map((r) => r.standardCode),
    )
    const subjectStandards = standardsForSubject(standards, assessment.subject)
    const unmetLevels = subjectStandards
      .filter((std) => !achievedCodes.has(std.standardCode))
      .map((std) => parseLevelNum(std.level))
    const nextLevel = unmetLevels.length > 0 ? Math.min(...unmetLevels) : 0

    const standardItems: StandardMasteryItem[] = subjectStandards.map((std) => {
      const requiredLevelNum = parseLevelNum(std.level)
      let masteryStatus: MasteryStatus
      if (ticked.length > 0) {
        masteryStatus = achievedCodes.has(std.standardCode)
          ? "Mastered"
          : requiredLevelNum === nextLevel
            ? "Next Target"
            : "Not Yet Achieved"
      } else if (achievedLevelNum >= requiredLevelNum) {
        masteryStatus = "Mastered"
      } else if (requiredLevelNum === achievedLevelNum + 1) {
        masteryStatus = "Next Target"
      } else {
        masteryStatus = "Not Yet Achieved"
      }
      return {
        standardCode: std.standardCode,
        description: std.description,
        requiredLevel: std.level,
        masteryStatus,
      }
    })
    const masteredCount = standardItems.filter((s) => s.masteryStatus === "Mastered").length
    results.push({
      studentId: assessment.studentId,
      fullName: assessment.fullName,
      subject: assessment.subject,
      examGrade: assessment.examGrade,
      achievedLevel: assessment.overallLevel,
      achievedLevelNum,
      standardItems,
      masteredCount,
      totalCount: standardItems.length,
      nextTarget: standardItems.find((s) => s.masteryStatus === "Next Target") ?? null,
    })
  }
  return results.sort((a, b) => b.achievedLevelNum - a.achievedLevelNum)
}

// ─── Upload Log ───────────────────────────────────────────────────────────────

export interface UploadLogEntry {
  id: number
  fileName: string
  type: "Attendance" | "Mastery"
  displayDateTime: string
  attendanceDate?: string
  status: "Success" | "Flagged"
  recordCount?: number
  flagDetail?: string
  isFlagged?: boolean
}

export async function loadUploadLog(): Promise<UploadLogEntry[]> {
  const res = await fetch("/api/upload-log")
  if (!res.ok) return []
  return res.json()
}

export async function prependUploadLog(
  entry: Omit<UploadLogEntry, "id">,
): Promise<void> {
  await fetch("/api/upload-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry),
  })
}

export async function deleteUploadLogEntry(id: number): Promise<void> {
  await fetch(new Request(`/api/upload-log/${safeSegment(id)}`, { method: "DELETE" }))
}

// ─── Observations ─────────────────────────────────────────────────────────────

export interface Observation {
  id: string
  date: string
  note: string
}

export async function loadObservations(studentId: string): Promise<Observation[]> {
  const res = await fetch(new Request(`/api/observations/${safeSegment(studentId)}`))
  if (!res.ok) return []
  return res.json()
}

export async function addObservation(
  studentId: string,
  date: string,
  note: string,
): Promise<Observation> {
  const res = await fetch(
    new Request(`/api/observations/${safeSegment(studentId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, note }),
    }),
  )
  return res.json()
}

export async function deleteObservation(studentId: string, id: string): Promise<void> {
  await fetch(
    new Request(`/api/observations/${safeSegment(studentId)}/${safeSegment(id)}`, { method: "DELETE" }),
  )
}
