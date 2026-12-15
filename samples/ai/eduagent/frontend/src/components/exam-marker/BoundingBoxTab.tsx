// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import React, { useState } from "react"
import { Upload, ArrowRight, CheckCircle2, Crop } from "lucide-react"
import type { DataEntry, BoundingBox } from "../../lib/ai-exam-marking/types"
import { BoundingBoxDrawer } from "./BoundingBoxDrawer"

interface BoundingBoxTabProps {
  dataEntries: DataEntry[]
  setDataEntries: React.Dispatch<React.SetStateAction<DataEntry[]>>
  onNext: () => void
}

export function BoundingBoxTab({
  dataEntries,
  setDataEntries,
  onNext,
}: BoundingBoxTabProps) {
  const [referenceImage, setReferenceImage] = useState<string>("")
  const [bboxEntryId, setBboxEntryId] = useState<string | null>(null)
  const [showBboxDrawer, setShowBboxDrawer] = useState(false)

  const handleRefImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string
      const img = new globalThis.Image()
      img.onload = () => {
        const canvas = document.createElement("canvas")
        canvas.width = 612
        canvas.height = 792
        const ctx = canvas.getContext("2d")
        if (ctx) {
          ctx.drawImage(img, 0, 0, 612, 792)
          setReferenceImage(canvas.toDataURL("image/jpeg", 0.95))
        } else {
          setReferenceImage(dataUrl)
        }
      }
      img.src = dataUrl
    }
    reader.readAsDataURL(file)
  }

  const saveBbox = (box: BoundingBox) => {
    if (!bboxEntryId) return
    setDataEntries((p) =>
      p.map((e) => (e.id === bboxEntryId ? { ...e, boundingBox: box } : e)),
    )
    setBboxEntryId(null)
    setShowBboxDrawer(false)
  }

  return (
    <>
      <div className="space-y-4">
        <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
          <h3 className="font-semibold text-[#171c1f] text-base mb-1">
            Bounding Box Setup
          </h3>
          <p className="text-xs text-[#64748b] mb-4">
            Upload a reference answer sheet and draw bounding boxes for each
            question
          </p>
          <label className="flex items-center gap-2 px-4 py-2 w-fit rounded-lg border border-dashed border-[#4f5bd5] text-sm text-[#444651] cursor-pointer hover:bg-[#f5f5fa] transition-colors">
            <Upload size={14} />
            {referenceImage
              ? "Replace Reference Image"
              : "Upload Reference Image"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleRefImageUpload}
            />
          </label>
          {referenceImage && (
            <div className="mt-4">
              <p className="text-xs text-[#64748b] mb-2">Reference image:</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={referenceImage}
                alt="reference"
                className="rounded-lg border border-[#eaeef2] max-h-64 object-contain"
              />
            </div>
          )}
        </div>

        {dataEntries.length > 0 && (
          <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-[#171c1f]">
                Question Bounding Boxes
              </h4>
              <button
                onClick={onNext}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[#171c1f] text-white hover:bg-[#2a2b3d] transition-colors"
              >
                Next: Grading <ArrowRight size={12} />
              </button>
            </div>
            <div className="space-y-2">
              {dataEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 p-3 rounded-lg bg-[#f5f5fa]"
                >
                  <div className="flex-1">
                    <span className="text-xs font-semibold text-[#4f5bd5]">
                      Q{entry.number}
                    </span>
                    <span className="text-xs text-[#444651] ml-2">
                      {entry.question.slice(0, 60)}…
                    </span>
                  </div>
                  {entry.boundingBox ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-green-600 flex items-center gap-1">
                        <CheckCircle2 size={12} /> Set
                      </span>
                      <button
                        onClick={() => {
                          if (!referenceImage)
                            return alert("Upload a reference image first")
                          setBboxEntryId(entry.id)
                          setShowBboxDrawer(true)
                        }}
                        className="text-xs text-[#64748b] hover:text-[#171c1f] transition-colors"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() =>
                          setDataEntries((p) =>
                            p.map((e) =>
                              e.id === entry.id
                                ? { ...e, boundingBox: undefined }
                                : e,
                            ),
                          )
                        }
                        className="text-xs text-[#64748b] hover:text-red-500 transition-colors"
                      >
                        Clear
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        if (!referenceImage)
                          return alert("Upload a reference image first")
                        setBboxEntryId(entry.id)
                        setShowBboxDrawer(true)
                      }}
                      className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-[#4f5bd5]/10 text-[#4f5bd5] font-medium hover:bg-[#4f5bd5]/20 transition-colors"
                    >
                      <Crop size={12} /> Draw
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {showBboxDrawer && referenceImage && bboxEntryId && (
        <BoundingBoxDrawer
          imageUrl={referenceImage}
          initialBox={
            dataEntries.find((e) => e.id === bboxEntryId)?.boundingBox
          }
          onSave={saveBbox}
          onClose={() => {
            setShowBboxDrawer(false)
            setBboxEntryId(null)
          }}
        />
      )}
    </>
  )
}
