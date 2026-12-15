// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import type { DataEntry, LLMResultEntry, SavedRecord } from "../../lib/ai-exam-marking/types"
import { safeIconPath } from "../../lib/safeUrl"

export function resizeImage(
  dataUrl: string,
  width: number,
  height: number,
): Promise<string> {
  return new Promise((resolve) => {
    const img = new globalThis.Image()
    img.onload = () => {
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext("2d")!
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas.toDataURL("image/jpeg", 0.9))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

/** In-memory cache for loaded icon data URLs (keyed by src). */
const _iconCache: Record<string, string> = {}

async function fetchImageDataUrl(src: string): Promise<string | null> {
  if (_iconCache[src]) return _iconCache[src]
  try {
    const res = await fetch(new Request(safeIconPath(src)))
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = reader.result as string
        _iconCache[src] = result
        resolve(result)
      }
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  const dataUrl = await fetchImageDataUrl(src)
  if (!dataUrl) return null
  return new Promise((resolve) => {
    const img = new globalThis.Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
}

async function annotateEntry(
  ctx: CanvasRenderingContext2D,
  overlayCtx: CanvasRenderingContext2D,
  entry: DataEntry,
  result: LLMResultEntry,
) {
  if (!entry.boundingBox) return
  const scaleX = 2480 / 612
  const scaleY = 3508 / 792
  const x1 = entry.boundingBox.x1 * scaleX
  const y1 = entry.boundingBox.y1 * scaleY
  const x2 = entry.boundingBox.x2 * scaleX

  const label = result.marksAwardedOverMaxMarks
  const [awarded, max] = label.split("/").map(Number)
  const kind: "correct" | "wrong" | "neutral" =
    Number.isFinite(awarded) && Number.isFinite(max) && max > 0
      ? awarded === max
        ? "correct"
        : awarded === 0
          ? "wrong"
          : "neutral"
      : "neutral"

  const padding = Math.round(2 * scaleX)
  const iconGap = Math.round(8 * scaleX)
  const fontSize = Math.round(28 * scaleX)

  const font = `italic ${fontSize}px 'Segoe Script', 'Brush Script MT', cursive`
  ctx.font = font
  overlayCtx.font = font
  const textWidth = ctx.measureText(label).width
  const textX = x2 - textWidth - padding
  const textY = y1 + fontSize + padding
  ctx.fillStyle = "red"
  overlayCtx.fillStyle = "red"
  ctx.fillText(label, textX, textY)
  overlayCtx.fillText(label, textX, textY)

  const iconSize = Math.round(52 * scaleX)
  const iconX = textX - iconGap - iconSize
  const iconY = textY - iconSize + Math.round(4 * scaleX)
  const iconImg = await loadImage(`/${kind}.png`)
  if (iconImg) {
    ctx.drawImage(iconImg, iconX, iconY, iconSize, iconSize)
    overlayCtx.drawImage(iconImg, iconX, iconY, iconSize, iconSize)
  }

  const feedback = result.feedback
  if (feedback && feedback !== "N/A") {
    const fbFontSize = Math.round(12 * scaleX)
    const fbFont = `italic ${fbFontSize}px 'Segoe Script', 'Brush Script MT', cursive`
    ctx.font = fbFont
    overlayCtx.font = fbFont
    const maxLineWidth = (x2 - x1 - padding * 2) * 1.5
    const lineHeight = fbFontSize + Math.round(4 * scaleX)
    const words = feedback.split(" ")
    const lines: string[] = []
    let current = ""
    for (const word of words) {
      const test = current ? `${current} ${word}` : word
      if (ctx.measureText(test).width > maxLineWidth && current) {
        lines.push(current)
        current = word
      } else {
        current = test
      }
    }
    if (current) lines.push(current)
    ctx.fillStyle = "red"
    overlayCtx.fillStyle = "red"
    let fy = textY + lineHeight
    for (const line of lines) {
      const fx = x2 - ctx.measureText(line).width - padding
      ctx.fillText(line, fx, fy)
      overlayCtx.fillText(line, fx, fy)
      fy += lineHeight
    }
  }
}

export async function buildAnnotatedImage(
  uploadedImage: string,
  results: LLMResultEntry[],
  dataEntries: DataEntry[],
): Promise<{ annotated: string; overlay: string }> {
  const img = new globalThis.Image()
  const loaded = await new Promise<boolean>((resolve) => {
    img.onload = () => resolve(true)
    img.onerror = () => resolve(false)
    img.src = uploadedImage
  })
  if (!loaded) return { annotated: uploadedImage, overlay: "" }

  const canvas = document.createElement("canvas")
  canvas.width = 2480
  canvas.height = 3508
  const ctx = canvas.getContext("2d")
  if (!ctx) return { annotated: uploadedImage, overlay: "" }

  const overlayCanvas = document.createElement("canvas")
  overlayCanvas.width = 2480
  overlayCanvas.height = 3508
  const overlayCtx = overlayCanvas.getContext("2d")
  if (!overlayCtx) return { annotated: uploadedImage, overlay: "" }

  ctx.drawImage(img, 0, 0, 2480, 3508)

  for (const entry of dataEntries) {
    const result = results.find(
      (r) => r.questionNumber === entry.number.toString(),
    )
    if (!entry.boundingBox || !result) continue
    await annotateEntry(ctx, overlayCtx, entry, result)
  }

  return {
    annotated: canvas.toDataURL("image/png"),
    overlay: overlayCanvas.toDataURL("image/png"),
  }
}

export function parseScore(value: string): [number, number] | null {
  const parts = value.split("/")
  if (parts.length !== 2) return null
  const a = parseFloat(parts[0] ?? "")
  const b = parseFloat(parts[1] ?? "")
  if (isNaN(a) || isNaN(b) || b === 0) return null
  return [a, b]
}

export function getRecordTotal(record: SavedRecord): [number, number] | null {
  const entries = record.llmResult.response
  if (!entries.length) return null
  const last = entries[entries.length - 1]
  if (!last) return null
  return parseScore(last.marksAccumulatedOverMaxMarksAccumulated)
}

export function recomputeAccumulated(results: LLMResultEntry[]): LLMResultEntry[] {
  let accMarks = 0
  let accMax = 0
  return results.map((r) => {
    const parsed = parseScore(r.marksAwardedOverMaxMarks)
    if (parsed) {
      accMarks += parsed[0]
      accMax += parsed[1]
    }
    return {
      ...r,
      marksAccumulatedOverMaxMarksAccumulated: `${accMarks}/${accMax}`,
    }
  })
}
