// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useRef, useState, DragEvent, ChangeEvent } from "react"
import { CheckCircle2 } from "lucide-react"
import type { LucideIcon } from "lucide-react"

interface DropzoneProps {
  id: string
  accept: string
  icon: LucideIcon
  title: string
  hint: string
  accentColor: string
  onUpload?: (file: File) => void
}

export default function Dropzone({
  id,
  accept,
  icon: Icon,
  title,
  hint,
  accentColor,
  onUpload,
}: DropzoneProps) {
  const [selectedFileObj, setSelectedFileObj] = useState<File | null>(null)
  const [isDragActive, setIsDragActive] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const setFile = (file: File) => setSelectedFileObj(file)

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragActive(true)
  }
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragActive(true)
  }
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragActive(false)
  }
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragActive(false)
    if (e.dataTransfer.files.length > 0) setFile(e.dataTransfer.files[0])
  }
  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) setFile(e.target.files[0])
  }
  const handleClear = () => {
    setSelectedFileObj(null)
    if (inputRef.current) inputRef.current.value = ""
  }

  return (
    <div
      className={`border-2 border-dashed rounded-lg p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors min-h-[160px] flex-1 ${
        isDragActive
          ? "border-[#00236f] bg-[#f0f4f8]"
          : selectedFileObj
            ? "border-[#00236f] bg-[#d3e4fe]"
            : "border-[#c5c5d3] hover:bg-[#f0f4f8]"
      }`}
      onClick={() => !selectedFileObj && inputRef.current?.click()}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {selectedFileObj ? (
        <>
          <CheckCircle2
            size={40}
            style={{ color: accentColor }}
            className="mb-3"
          />
          <p className="text-sm font-semibold text-[#171c1f] mb-1 break-all px-2">
            {selectedFileObj.name}
          </p>
          <p className="text-xs text-[#444651] mb-3">File ready to upload</p>
          <div className="flex gap-2">
            <button
              className="text-xs font-semibold py-1.5 px-4 rounded text-white transition-colors"
              style={{ backgroundColor: accentColor }}
              onClick={(e) => {
                e.stopPropagation()
                onUpload?.(selectedFileObj)
                handleClear()
              }}
            >
              Upload Now
            </button>
            <button
              className="text-xs font-semibold py-1.5 px-4 rounded bg-[#dfe3e7] text-[#171c1f] hover:bg-[#c5c5d3] transition-colors"
              onClick={(e) => {
                e.stopPropagation()
                handleClear()
              }}
            >
              Clear
            </button>
          </div>
        </>
      ) : (
        <>
          <Icon size={40} className="text-[#444651] mb-3" />
          <p className="text-sm text-[#171c1f] mb-1">{title}</p>
          <p className="text-xs text-[#444651] mb-4">{hint}</p>
          <button
            className="bg-[#dfe3e7] text-[#171c1f] text-xs font-semibold py-2 px-4 rounded hover:bg-[#c5c5d3] transition-colors"
            onClick={(e) => {
              e.stopPropagation()
              inputRef.current?.click()
            }}
          >
            Select File
          </button>
        </>
      )}
      <input
        ref={inputRef}
        accept={accept}
        className="hidden"
        id={id}
        type="file"
        onChange={handleChange}
      />
    </div>
  )
}
