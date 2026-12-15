// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useState, FormEvent } from "react"
import {
  ArrowLeft,
  CheckCircle2,
  User,
  GraduationCap,
  Phone,
  Save,
} from "lucide-react"
import { addStudent, updateStudent, type Student } from "../lib/studentStorage"

interface FormData {
  fullName: string
  studentId: string
  gender: string
  dob: string
  grade: string
  classSection: string
  enrollmentDate: string
  guardianName: string
  contactNumber: string
  contactEmail: string
}

const initialFormData: FormData = {
  fullName: "",
  studentId: "",
  gender: "",
  dob: "",
  grade: "",
  classSection: "",
  enrollmentDate: "",
  guardianName: "",
  contactNumber: "",
  contactEmail: "",
}

const fieldClass =
  "border border-[#757682] rounded-lg px-4 py-2 bg-[#f6fafe] text-sm text-[#171c1f] focus:ring-2 focus:ring-[#00236f] focus:border-[#00236f] focus:outline-none transition-shadow"

const labelClass =
  "text-xs font-semibold text-[#171c1f] uppercase tracking-wider"

const sectionHeading = (Icon: React.ElementType, title: string) => (
  <div className="border-b border-[#dfe3e7] pb-2 mb-4 flex items-center gap-2">
    <Icon size={20} className="text-[#00236f]" />
    <h3 className="text-base font-semibold text-[#171c1f]">{title}</h3>
  </div>
)

export default function AddStudentForm({
  onBack,
  initialStudent,
}: {
  onBack: () => void
  initialStudent?: Student
}) {
  const isEditing = !!initialStudent
  const [formData, setFormData] = useState<FormData>(
    initialStudent
      ? {
          fullName: initialStudent.fullName,
          studentId: initialStudent.id,
          gender: initialStudent.gender,
          dob: initialStudent.dob,
          grade: initialStudent.grade,
          classSection: initialStudent.classSection,
          enrollmentDate: initialStudent.enrollmentDate,
          guardianName: initialStudent.guardianName,
          contactNumber: initialStudent.contactNumber,
          contactEmail: initialStudent.contactEmail,
        }
      : initialFormData,
  )
  const [submitted, setSubmitted] = useState(false)

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
    setSubmitted(false)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (isEditing && initialStudent) {
      await updateStudent(initialStudent.id, {
        fullName: formData.fullName,
        gender: formData.gender,
        dob: formData.dob,
        grade: formData.grade,
        classSection: formData.classSection,
        enrollmentDate: formData.enrollmentDate,
        guardianName: formData.guardianName,
        contactNumber: formData.contactNumber,
        contactEmail: formData.contactEmail,
      })
    } else {
      await addStudent({
        id: formData.studentId || undefined,
        fullName: formData.fullName,
        gender: formData.gender,
        dob: formData.dob,
        grade: formData.grade,
        classSection: formData.classSection,
        enrollmentDate: formData.enrollmentDate,
        guardianName: formData.guardianName,
        contactNumber: formData.contactNumber,
        contactEmail: formData.contactEmail,
      })
    }
    setSubmitted(true)
    setTimeout(() => {
      setSubmitted(false)
      setFormData(initialFormData)
      onBack()
    }, 1500)
  }

  const handleCancel = () => {
    setFormData(initialFormData)
    setSubmitted(false)
    onBack()
  }

  return (
    <div className="p-6 flex-1 overflow-y-auto">
      {/* Page Header */}
      <div className="max-w-5xl mx-auto w-full flex flex-col gap-6">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1 text-[#444651] hover:text-[#00236f] text-sm mb-2 transition-colors"
        >
          <ArrowLeft size={16} />
          Back to Students List
        </button>
        <h2 className="text-2xl font-bold text-[#171c1f]">
          {isEditing ? "Edit Student Profile" : "Add New Student"}
        </h2>
        <p className="text-base text-[#444651] mt-1">
          {isEditing
            ? "Update the student's profile information."
            : "Register a new student profile in the academic system."}
        </p>
      </div>

      {/* Success Banner */}
      {submitted && (
        <div className="max-w-5xl mx-auto mb-4 flex items-center gap-3 bg-green-50 border border-green-200 text-green-800 rounded-xl px-6 py-3">
          <CheckCircle2 size={20} />
          <span className="text-sm font-semibold">
            {isEditing
              ? "Student updated successfully!"
              : "Student saved successfully!"}
          </span>
        </div>
      )}

      {/* Form Container */}
      <div className="bg-[#f6fafe] rounded-xl border border-[#c5c5d3] shadow-sm overflow-hidden max-w-5xl mx-auto">
        <form onSubmit={handleSubmit} className="p-6 md:p-8 space-y-8">
          {/* Personal Information */}
          <section>
            {sectionHeading(User, "Personal Information")}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="fullName">
                  Full Name *
                </label>
                <input
                  className={fieldClass}
                  id="fullName"
                  name="fullName"
                  placeholder="e.g. Jane Doe"
                  required
                  type="text"
                  value={formData.fullName}
                  onChange={handleChange}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="studentId">
                  Student ID {!isEditing && "(Leave blank to auto-generate)"}
                </label>
                <input
                  className={fieldClass}
                  id="studentId"
                  name="studentId"
                  placeholder="e.g. STU-2024-001"
                  type="text"
                  value={formData.studentId}
                  disabled={isEditing}
                  onChange={handleChange}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass}>Gender *</label>
                <div className="flex items-center gap-4 py-2">
                  {["Female", "Male", "Other"].map((option) => (
                    <label
                      key={option}
                      className="inline-flex items-center cursor-pointer"
                    >
                      <input
                        className="text-[#00236f] focus:ring-[#00236f] h-4 w-4 border-[#757682]"
                        name="gender"
                        type="radio"
                        required
                        value={option.toLowerCase()}
                        checked={formData.gender === option.toLowerCase()}
                        onChange={handleChange}
                      />
                      <span className="ml-2 text-sm text-[#171c1f]">
                        {option}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="dob">
                  Date of Birth *
                </label>
                <input
                  className={fieldClass}
                  id="dob"
                  name="dob"
                  required
                  type="date"
                  value={formData.dob}
                  onChange={handleChange}
                />
              </div>
            </div>
          </section>

          {/* Academic Details */}
          <section>
            {sectionHeading(GraduationCap, "Academic Details")}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="grade">
                  Form / Standard *
                </label>
                <select
                  className={fieldClass}
                  id="grade"
                  name="grade"
                  required
                  value={formData.grade}
                  onChange={handleChange}
                >
                  <option value="" disabled>
                    Select Form
                  </option>
                  {[1, 2, 3, 4, 5].map((g) => (
                    <option key={g} value={String(g)}>
                      Form {g}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="classSection">
                  Class Section
                </label>
                <select
                  className={fieldClass}
                  id="classSection"
                  name="classSection"
                  value={formData.classSection}
                  onChange={handleChange}
                >
                  <option value="" disabled>
                    Select Section
                  </option>
                  {["A", "B", "C"].map((s) => (
                    <option key={s} value={s}>
                      Section {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="enrollmentDate">
                  Enrollment Date
                </label>
                <input
                  className={fieldClass}
                  id="enrollmentDate"
                  name="enrollmentDate"
                  type="date"
                  value={formData.enrollmentDate}
                  onChange={handleChange}
                />
              </div>
            </div>
          </section>

          {/* Contact Information */}
          <section>
            {sectionHeading(Phone, "Contact Information")}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex flex-col gap-1 md:col-span-2">
                <label className={labelClass} htmlFor="guardianName">
                  Parent / Guardian Name *
                </label>
                <input
                  className={fieldClass}
                  id="guardianName"
                  name="guardianName"
                  placeholder="Full Name of Primary Contact"
                  required
                  type="text"
                  value={formData.guardianName}
                  onChange={handleChange}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="contactNumber">
                  Contact Number *
                </label>
                <input
                  className={fieldClass}
                  id="contactNumber"
                  name="contactNumber"
                  placeholder="(+60) xx-xxxxxxx"
                  required
                  type="tel"
                  value={formData.contactNumber}
                  onChange={handleChange}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className={labelClass} htmlFor="contactEmail">
                  Email Address
                </label>
                <input
                  className={fieldClass}
                  id="contactEmail"
                  name="contactEmail"
                  placeholder="parent@example.com"
                  type="email"
                  value={formData.contactEmail}
                  onChange={handleChange}
                />
              </div>
            </div>
          </section>

          {/* Action Buttons */}
          <div className="pt-6 flex justify-end gap-4 border-t border-[#dfe3e7]">
            <button
              className="px-6 py-2 bg-[#e4e9ed] hover:bg-[#dfe3e7] text-[#00236f] text-sm font-semibold rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-[#00236f] focus:ring-offset-2"
              type="button"
              onClick={handleCancel}
            >
              Cancel
            </button>
            <button
              className="px-6 py-2 bg-[#00236f] hover:bg-[#264191] text-white text-sm font-semibold rounded-lg transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-[#00236f] focus:ring-offset-2 flex items-center gap-2"
              type="submit"
            >
              <Save size={18} />
              {isEditing ? "Save Changes" : "Save Student"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
