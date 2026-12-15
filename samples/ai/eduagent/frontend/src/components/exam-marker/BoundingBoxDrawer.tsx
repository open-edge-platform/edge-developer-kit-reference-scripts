// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import React, { useState, useRef, useEffect, useCallback } from "react"
import { X } from "lucide-react"
import type { BoundingBox } from "../../lib/ai-exam-marking/types"

interface BoundingBoxDrawerProps {
  imageUrl: string
  initialBox?: BoundingBox
  onSave: (box: BoundingBox) => void
  onClose: () => void
}

export function BoundingBoxDrawer({
  imageUrl,
  initialBox,
  onSave,
  onClose,
}: BoundingBoxDrawerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState(false)
  const [start, setStart] = useState<{ x: number; y: number } | null>(null)
  const [box, setBox] = useState<BoundingBox | null>(initialBox ?? null)
  const imgRef = useRef<HTMLImageElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const img = new globalThis.Image()
    img.onload = () => {
      imgRef.current = img
      canvas.width = 612
      canvas.height = 792
      const ctx = canvas.getContext("2d")!
      ctx.drawImage(img, 0, 0, 612, 792)
      if (initialBox) {
        ctx.strokeStyle = "#b0b8ff"
        ctx.lineWidth = 2
        ctx.strokeRect(
          initialBox.x1,
          initialBox.y1,
          initialBox.x2 - initialBox.x1,
          initialBox.y2 - initialBox.y1,
        )
        ctx.fillStyle = "rgba(176,184,255,0.15)"
        ctx.fillRect(
          initialBox.x1,
          initialBox.y1,
          initialBox.x2 - initialBox.x1,
          initialBox.y2 - initialBox.y1,
        )
      }
    }
    img.src = imageUrl
  }, [imageUrl, initialBox])

  const redraw = useCallback((currentBox: BoundingBox | null) => {
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !img) return
    const ctx = canvas.getContext("2d")!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, 612, 792)
    if (currentBox) {
      ctx.strokeStyle = "#b0b8ff"
      ctx.lineWidth = 2
      ctx.strokeRect(
        currentBox.x1,
        currentBox.y1,
        currentBox.x2 - currentBox.x1,
        currentBox.y2 - currentBox.y1,
      )
      ctx.fillStyle = "rgba(176,184,255,0.15)"
      ctx.fillRect(
        currentBox.x1,
        currentBox.y1,
        currentBox.x2 - currentBox.x1,
        currentBox.y2 - currentBox.y1,
      )
    }
  }, [])

  const getPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect()
    const scaleX = 612 / rect.width
    const scaleY = 792 / rect.height
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    }
  }

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setDrawing(true)
    setStart(getPos(e))
    setBox(null)
  }

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drawing || !start) return
    const pos = getPos(e)
    const newBox: BoundingBox = {
      x1: Math.min(start.x, pos.x),
      y1: Math.min(start.y, pos.y),
      x2: Math.max(start.x, pos.x),
      y2: Math.max(start.y, pos.y),
    }
    setBox(newBox)
    redraw(newBox)
  }

  const onMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setDrawing(false)
    if (!start) return
    const pos = getPos(e)
    const finalBox: BoundingBox = {
      x1: Math.min(start.x, pos.x),
      y1: Math.min(start.y, pos.y),
      x2: Math.max(start.x, pos.x),
      y2: Math.max(start.y, pos.y),
    }
    setBox(finalBox)
    redraw(finalBox)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-lg w-full mx-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-[#171c1f]">Draw Bounding Box</h3>
          <button
            onClick={onClose}
            className="text-[#94a3b8] hover:text-[#171c1f]"
          >
            <X size={18} />
          </button>
        </div>
        <p className="text-xs text-[#64748b] mb-3">
          Click and drag to draw a bounding box around the answer area for this
          question.
        </p>
        <canvas
          ref={canvasRef}
          className="w-full border border-gray-200 rounded-lg cursor-crosshair"
          style={{ maxHeight: "60vh", objectFit: "contain" }}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
        />
        <div className="flex gap-2 mt-4 justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm rounded-lg border border-gray-200 text-[#444651] hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            disabled={!box}
            onClick={() => box && onSave(box)}
            className="px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Save Bounding Box
          </button>
        </div>
      </div>
    </div>
  )
}
