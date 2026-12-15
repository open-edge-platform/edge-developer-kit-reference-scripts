// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import React, { useState, useRef, useEffect, useCallback } from "react"
import { v4 as uuidv4 } from "uuid"
import { jsPDF } from "jspdf"
import {
  RefreshCw,
  Download,
  AlertCircle,
  Settings2,
  Loader2,
  Camera,
  Printer,
  ClipboardList,
  ScanText,
  Upload,
  X,
  FolderOpen,
  Eye,
  EyeOff,
} from "lucide-react"
import type { DataEntry, LLMResultEntry, MarkingResult, SavedRecord } from "../../lib/ai-exam-marking/types"
import type { GradingEntry } from "./types"
import { DEFAULT_OCR_PROMPT, DEFAULT_LLM_PROMPT, DEFAULT_WATCH_FOLDER } from "./constants"
import { buildAnnotatedImage, parseScore, recomputeAccumulated, resizeImage } from "./utils"
import { Modal } from "./Modal"
import { loadStudents } from "../../lib/studentStorage"
import type { Student } from "../../lib/studentStorage"

// ─── Component ────────────────────────────────────────────────────────────────

interface GradingTabProps {
  dataEntries: DataEntry[]
  setRecords: React.Dispatch<React.SetStateAction<SavedRecord[]>>
  gradingEntries: GradingEntry[]
  setGradingEntries: React.Dispatch<React.SetStateAction<GradingEntry[]>>
}

export function GradingTab({ dataEntries, setRecords, gradingEntries, setGradingEntries }: GradingTabProps) {
  const [ocrPrompt, setOcrPrompt] = useState(DEFAULT_OCR_PROMPT)
  const [llmPrompt, setLlmPrompt] = useState(DEFAULT_LLM_PROMPT)
  const [showSettings, setShowSettings] = useState(false)
  const [previewEntry, setPreviewEntry] = useState<GradingEntry | null>(null)
  const [reviewEntry, setReviewEntry] = useState<{
    entryId: string
    uploadedImage: string
    label: string
    ocrText: string
    llmResults: LLMResultEntry[]
    studentName?: string
    studentId?: string
  } | null>(null)
  const [isRegenerating, setIsRegenerating] = useState(false)
  const [students, setStudents] = useState<Student[]>([])
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [inputMode, setInputMode] = useState<"upload" | "camera" | "watch">("upload")
  const [watchFolder, setWatchFolder] =   useState(DEFAULT_WATCH_FOLDER)
  const [watchActive, setWatchActive] = useState(false)
  const [watchStatus, setWatchStatus] = useState<{
    filesFound: number
    error: string | null
  }>({ filesFound: 0, error: null })

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const processingQueueRef = useRef<{ id: string; dataUrl: string; base64: string }[]>([])
  const isProcessingRef = useRef(false)
  const drainRef = useRef<() => void>(() => {})
  const watchIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Load class roster once on mount
  useEffect(() => {
    loadStudents().then(setStudents).catch(() => {})
  }, [])

  const updateGrading = (id: string, patch: Partial<GradingEntry>) =>
    setGradingEntries((p) =>
      p.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    )

  const processImage = async (
    entryId: string,
    dataUrl: string,
    base64: string,
  ) => {
    updateGrading(entryId, {
      isProcessing: true,
      error: undefined,
      processingStep: "Exam Marking Assistant is reading and marking…",
      ocrText: undefined,
      llmResults: undefined,
      annotatedImage: "",
    })

    try {
      const sortedEntries = [...(dataEntries ?? [])].sort((a, b) => a.number - b.number)
      const markRes = await fetch("/api/exam-marker/mark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: base64,
          ocrPrompt,
          gradingPrompt: llmPrompt,
          entries: sortedEntries.map((e) => ({
            number: e.number,
            question: e.question,
            marks: e.marks,
            scheme: e.scheme,
          })),
        }),
      })
      if (!markRes.ok) {
        const body = (await markRes.json().catch(() => null)) as Record<string, unknown> | null
        throw new Error(`Marking failed: ${(body?.error as string) ?? markRes.statusText}`)
      }
      const marked = (await markRes.json()) as MarkingResult

      const ocrResult = marked.ocr
      let studentName = marked.studentName
      let studentId = marked.studentId
      updateGrading(entryId, { studentName, studentId })

      // Randomly assign a student from the class roster
      if (students.length > 0) {
        const rand = new Uint32Array(1)
        crypto.getRandomValues(rand)
        const pick = students[rand[0]! % students.length]!
        studentName = pick.fullName
        studentId = pick.id
        updateGrading(entryId, { studentName, studentId })
      }

      const newResults: LLMResultEntry[] = marked.results
      const lastPrompt = marked.prompt

      updateGrading(entryId, { processingStep: "Annotating image…" })
      const { annotated, overlay } = await buildAnnotatedImage(dataUrl, newResults, dataEntries)
      const ocrText = Object.entries(ocrResult)
        .map(([n, v]) => `${n}. ${v.question}\n${v.answer}`)
        .join("\n\n")

      updateGrading(entryId, {
        annotatedImage: annotated,
        overlayImage: overlay,
        ocrText,
        llmResults: newResults,
        isProcessing: false,
      })

      const record: SavedRecord = {
        id: entryId,
        timestamp: new Date().toISOString(),
        studentName: studentName || undefined,
        studentId: studentId || entryId || undefined,
        dataEntries: (dataEntries ?? []).map((e) => ({
          number: e.number.toString(),
          question: e.question,
          marks: e.marks.toString(),
          scheme: e.scheme,
        })),
        ocrResult: {
          text: ocrText,
          imagePreview: annotated,
          overlayImage: overlay,
        },
        llmResult: { prompt: lastPrompt, response: newResults },
      }
      fetch("/api/exam-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
      }).catch(() => {})

      setRecords((p) => {
        const idx = p.findIndex((r) => r.id === record.id)
        const next =
          idx >= 0 ? p.map((r, i) => (i === idx ? record : r)) : [record, ...p]
        return next.sort(
          (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        )
      })
    } catch (err) {
      updateGrading(entryId, {
        isProcessing: false,
        error:
          err instanceof Error
            ? err.message
            : "Processing failed. Please try again.",
      })
    }
  }

  useEffect(() => {
    drainRef.current = () => {
      if (isProcessingRef.current) return
      const next = processingQueueRef.current.shift()
      if (!next) return
      isProcessingRef.current = true
      processImage(next.id, next.dataUrl, next.base64).finally(() => {
        isProcessingRef.current = false
        drainRef.current()
      })
    }
  })

  const addImageFromDataUrl = useCallback((dataUrl: string) => {
    const id = uuidv4().replace(/-/g, "").slice(0, 8)
    const base64 = dataUrl.split(",")[1] ?? ""
    setGradingEntries((p) => [
      ...p,
      {
        id,
        uploadedImage: dataUrl,
        annotatedImage: "",
        isProcessing: true,
        processingStep: "Queued…",
      },
    ])
    processingQueueRef.current.push({ id, dataUrl, base64 })
    drainRef.current()
  }, [])

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ""
    for (const file of files) {
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader()
        reader.onload = (ev) => {
          const result = ev.target?.result
          resolve(typeof result === "string" ? result : null)
        }
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(file)
      })
      if (!dataUrl) continue
      try {
        addImageFromDataUrl(await resizeImage(dataUrl, 612, 792))
      } catch {
        // skip files that can't be decoded
      }
    }
  }

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraActive(false)
  }, [])

  const startCamera = useCallback(async () => {
    setCameraError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }
      setCameraActive(true)
    } catch {
      setCameraError(
        "Unable to access the camera. Check browser permissions and try again.",
      )
    }
  }, [])

  const captureFromCamera = useCallback(async () => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement("canvas")
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9)
    addImageFromDataUrl(await resizeImage(dataUrl, 612, 792))
  }, [addImageFromDataUrl])

  const stopWatching = useCallback(() => {
    if (watchIntervalRef.current) {
      clearInterval(watchIntervalRef.current)
      watchIntervalRef.current = null
    }
    setWatchActive(false)
  }, [])

  const startWatching = useCallback(async () => {
    if (!watchFolder.trim()) return
    setWatchActive(true)
    setWatchStatus({ filesFound: 0, error: null })

    const poll = async () => {
      try {
        const res = await fetch(
          `/api/exam-marker/scan-folder?folder=${encodeURIComponent(watchFolder.trim())}`,
        )
        const data = (await res.json()) as {
          files?: { name: string; data: string }[]
          error?: string
        }
        if (!res.ok) {
          setWatchStatus((prev) => ({ ...prev, error: data.error ?? "Failed to scan folder" }))
          return
        }
        const files = data.files ?? []
        if (files.length > 0) {
          setWatchStatus((prev) => ({
            filesFound: prev.filesFound + files.length,
            error: null,
          }))
          for (const file of files) {
            addImageFromDataUrl(await resizeImage(file.data, 612, 792))
          }
        }
      } catch {
        setWatchStatus((prev) => ({ ...prev, error: "Network error scanning folder" }))
      }
    }

    await poll()
    watchIntervalRef.current = setInterval(poll, 3000)
  }, [watchFolder, addImageFromDataUrl])

  useEffect(() => {
    if (inputMode !== "camera") stopCamera()
    if (inputMode !== "watch") stopWatching()
  }, [inputMode, stopCamera, stopWatching])

  useEffect(() => stopCamera, [stopCamera])
  useEffect(() => stopWatching, [stopWatching])

  const regenerateFromReview = async () => {
    if (!reviewEntry) return
    setIsRegenerating(true)
    try {
      const results = recomputeAccumulated(reviewEntry.llmResults)
      const { annotated, overlay } = await buildAnnotatedImage(
        reviewEntry.uploadedImage,
        results,
        dataEntries,
      )
      updateGrading(reviewEntry.entryId, {
        annotatedImage: annotated,
        overlayImage: overlay,
        llmResults: results,
        reviewed: true,
      })
      const record: SavedRecord = {
        id: reviewEntry.entryId,
        timestamp: new Date().toISOString(),
        studentName: reviewEntry.studentName || undefined,
        studentId: reviewEntry.studentId || reviewEntry.entryId || undefined,
        dataEntries: (dataEntries ?? []).map((e) => ({
          number: e.number.toString(),
          question: e.question,
          marks: e.marks.toString(),
          scheme: e.scheme,
        })),
        ocrResult: {
          text: reviewEntry.ocrText,
          imagePreview: annotated,
          overlayImage: overlay,
        },
        llmResult: { prompt: llmPrompt, response: results },
      }
      fetch("/api/exam-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record),
      }).catch(() => {})

      setRecords((p) => {
        const idx = p.findIndex((r) => r.id === record.id)
        const next =
          idx >= 0 ? p.map((r, i) => (i === idx ? record : r)) : [record, ...p]
        return next.sort(
          (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        )
      })
      setReviewEntry(null)
    } finally {
      setIsRegenerating(false)
    }
  }

  const printOverlay = (overlay: string, label: string) => {
    if (!overlay.startsWith("data:image/")) return
    const win = window.open("", "_blank")
    if (!win) return
    const doc = win.document
    doc.title = label
    const style = doc.createElement("style")
    style.textContent =
      "@page{size:A4;margin:0}body{margin:0;padding:0}" +
      "img{width:100%;height:auto;display:block}"
    doc.head.appendChild(style)
    const img = doc.createElement("img")
    img.src = overlay
    doc.body.appendChild(img)
    win.onload = () => {
      win.print()
      win.close()
    }
  }

  const downloadImage = (image: string, name: string) => {
    const link = document.createElement("a")
    link.href = image
    link.download = name
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const exportGradingPDF = (entry: GradingEntry) => {
    const doc = new jsPDF()
    const margin = 14
    const maxWidth = doc.internal.pageSize.getWidth() - margin * 2
    let y = 20
    const addText = (text: string, size = 10, bold = false) => {
      doc.setFontSize(size)
      doc.setFont("helvetica", bold ? "bold" : "normal")
      const lines = doc.splitTextToSize(text, maxWidth)
      for (const line of lines) {
        if (y > 275) {
          doc.addPage()
          y = 20
        }
        doc.text(line, margin, y)
        y += size * 0.5
      }
      y += 2
    }
    addText(`Grading Report — ${entry.studentName ?? entry.id}`, 16, true)
    addText(`Exported: ${new Date().toLocaleString()}`, 9)
    y += 4
    if (entry.llmResults?.length) {
      addText("LLM Grading Analysis", 13, true)
      for (const r of entry.llmResults) {
        addText(`Q${r.questionNumber} — ${r.marksAwardedOverMaxMarks}`, 11, true)
        addText(`Answer: ${r.extractedAnswer}`, 9)
        addText(`Feedback: ${r.feedback}`, 9)
        if (r.humanReview) addText("⚠ Flagged for human review", 9)
        y += 2
      }
    }
    if (entry.annotatedImage?.startsWith("data:image")) {
      try {
        doc.addPage()
        y = 20
        addText("Annotated Image", 13, true)
        const props = doc.getImageProperties(entry.annotatedImage)
        const w = maxWidth
        const h = (props.height / props.width) * w
        doc.addImage(entry.annotatedImage, "PNG", margin, y, w, Math.min(h, 200))
      } catch {
        /* skip */
      }
    }
    doc.save(`grading-${entry.studentId ?? entry.id}.pdf`)
  }

  return (
    <>
      <div className="space-y-4">
        <div className="bg-white/80 rounded-2xl p-6 shadow-sm border border-[#eaeef2]">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-[#171c1f] text-base">
                Grade Exam Papers
              </h3>
              <p className="text-xs text-[#64748b] mt-0.5">
                Upload student answer sheets to auto-grade with AI
              </p>
            </div>
            <button
              onClick={() => setShowSettings(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[#f5f5fa] text-[#444651] hover:bg-[#eaeef2] transition-colors"
            >
              <Settings2 size={12} /> Prompts
            </button>
          </div>

          {dataEntries.length === 0 && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-800 mb-4">
              ⚠ No marking scheme defined. Go to &quot;Marking Scheme&quot; tab first.
            </div>
          )}

          <div className="inline-flex gap-1 bg-[#eaeef2] rounded-lg p-1 mb-4">
            <button
              onClick={() => setInputMode("upload")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                inputMode === "upload"
                  ? "bg-white text-[#171c1f] shadow-sm"
                  : "text-[#444651] hover:text-[#171c1f]"
              }`}
            >
              <Upload size={12} /> Upload
            </button>
            <button
              onClick={() => setInputMode("camera")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                inputMode === "camera"
                  ? "bg-white text-[#171c1f] shadow-sm"
                  : "text-[#444651] hover:text-[#171c1f]"
              }`}
            >
              <Camera size={12} /> Camera
            </button>
            <button
              onClick={() => setInputMode("watch")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                inputMode === "watch"
                  ? "bg-white text-[#171c1f] shadow-sm"
                  : "text-[#444651] hover:text-[#171c1f]"
              }`}
            >
              <FolderOpen size={12} /> File Watcher
            </button>
          </div>

          {inputMode === "upload" ? (
            <label className="flex items-center gap-2 px-4 py-2 w-fit rounded-lg border border-dashed border-[#4f5bd5] text-sm text-[#444651] cursor-pointer hover:bg-[#f5f5fa] transition-colors">
              <Upload size={14} />
              Upload Answer Sheets
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleFileUpload}
              />
            </label>
          ) : inputMode === "watch" ? (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={watchFolder}
                  onChange={(e) => setWatchFolder(e.target.value)}
                  placeholder={DEFAULT_WATCH_FOLDER}
                  disabled={watchActive}
                  onKeyDown={(e) => e.key === "Enter" && !watchActive && startWatching()}
                  className="flex-1 border border-[#eaeef2] rounded-lg px-3 py-2 text-sm text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5] disabled:bg-[#f5f5fa] disabled:text-[#94a3b8] font-mono"
                />
                {!watchActive ? (
                  <button
                    onClick={startWatching}
                    disabled={!watchFolder.trim()}
                    className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Eye size={14} /> Watch
                  </button>
                ) : (
                  <button
                    onClick={stopWatching}
                    className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg border border-gray-200 text-[#444651] hover:bg-gray-50 transition-colors"
                  >
                    <EyeOff size={14} /> Stop
                  </button>
                )}
              </div>
              {watchActive && (
                <div className="flex items-center gap-2 text-xs text-[#64748b]">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse inline-block" />
                  Watching for new images · polls every 3 s
                  {watchStatus.filesFound > 0 && (
                    <span className="text-green-600 font-medium">
                      · {watchStatus.filesFound} file{watchStatus.filesFound !== 1 ? "s" : ""} queued
                    </span>
                  )}
                </div>
              )}
              {watchStatus.error && (
                <p className="text-xs text-red-500 flex items-center gap-1">
                  <AlertCircle size={12} /> {watchStatus.error}
                </p>
              )}
              <p className="text-xs text-[#94a3b8]">
                Drop image files into the folder — they are automatically queued and moved to{" "}
                <code className="font-mono">.scanned/</code> after pickup.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative w-full max-w-md rounded-lg overflow-hidden bg-black/90 border border-[#eaeef2] aspect-[4/3] flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-contain ${cameraActive ? "" : "hidden"}`}
                />
                {!cameraActive && (
                  <div className="text-center text-xs text-white/70 px-4">
                    <Camera size={28} className="mx-auto mb-2 opacity-70" />
                    Camera is off
                  </div>
                )}
              </div>
              {cameraError && (
                <p className="text-xs text-red-500 flex items-center gap-1">
                  <AlertCircle size={12} /> {cameraError}
                </p>
              )}
              <div className="flex gap-2">
                {!cameraActive ? (
                  <button
                    onClick={startCamera}
                    className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors"
                  >
                    <Camera size={14} /> Start Camera
                  </button>
                ) : (
                  <>
                    <button
                      onClick={captureFromCamera}
                      className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors"
                    >
                      <Camera size={14} /> Capture Photo
                    </button>
                    <button
                      onClick={stopCamera}
                      className="flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg border border-gray-200 text-[#444651] hover:bg-gray-50 transition-colors"
                    >
                      <X size={14} /> Stop
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {gradingEntries.length > 0 && (
          <div className="space-y-3">
            {gradingEntries.map((entry) => (
              <div
                key={entry.id}
                className="bg-white/80 rounded-2xl p-4 shadow-sm border border-[#eaeef2]"
              >
                <div className="flex items-start gap-4">
                  <div className="shrink-0 w-16 h-20 rounded-lg overflow-hidden bg-[#f5f5fa] border border-[#eaeef2]">
                    {entry.annotatedImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={entry.annotatedImage}
                        alt="annotated"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={entry.uploadedImage}
                        alt="uploaded"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold text-[#171c1f]">
                          {entry.studentName || "Unknown Student"}
                        </p>
                        <p className="text-xs text-[#64748b]">
                          ID: {entry.studentId || entry.id}
                        </p>
                      </div>
                      {!entry.isProcessing && !entry.error && entry.llmResults && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setPreviewEntry(entry)}
                            className="text-xs px-2 py-1 rounded bg-[#4f5bd5]/10 text-[#4f5bd5] font-medium hover:bg-[#4f5bd5]/20 transition-colors"
                          >
                            View
                          </button>
                          <button
                            onClick={() =>
                              setReviewEntry({
                                entryId: entry.id,
                                uploadedImage: entry.uploadedImage,
                                label: entry.studentName || entry.studentId || entry.id,
                                ocrText: entry.ocrText ?? "",
                                llmResults: (entry.llmResults ?? []).map((r) => ({ ...r })),
                                studentName: entry.studentName,
                                studentId: entry.studentId,
                              })
                            }
                            className={`text-xs px-2 py-1 rounded font-medium transition-colors ${
                              !entry.reviewed && entry.llmResults.some((r) => r.humanReview)
                                ? "bg-amber-100 text-amber-700 hover:bg-amber-200"
                                : "bg-[#f5f5fa] text-[#444651] hover:bg-[#eaeef2]"
                            }`}
                          >
                            Review
                          </button>
                          <button
                            onClick={() => exportGradingPDF(entry)}
                            className="text-xs px-2 py-1 rounded bg-[#f5f5fa] text-[#444651] hover:bg-[#eaeef2] transition-colors"
                          >
                            <Download size={12} />
                          </button>
                          <button
                            onClick={() =>
                              setGradingEntries((p) =>
                                p.filter((g) => g.id !== entry.id),
                              )
                            }
                            className="text-xs px-2 py-1 rounded bg-[#f5f5fa] text-[#94a3b8] hover:text-red-500 hover:bg-red-50 transition-colors"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      )}
                      {entry.error && (
                        <button
                          onClick={() => {
                            const base64 = entry.uploadedImage.split(",")[1] ?? ""
                            updateGrading(entry.id, {
                              isProcessing: true,
                              error: undefined,
                              processingStep: "Queued…",
                            })
                            processingQueueRef.current.push({
                              id: entry.id,
                              dataUrl: entry.uploadedImage,
                              base64,
                            })
                            drainRef.current()
                          }}
                          className="text-xs flex items-center gap-1 px-2 py-1 rounded bg-[#f5f5fa] text-[#444651] hover:bg-[#eaeef2]"
                        >
                          <RefreshCw size={12} /> Retry
                        </button>
                      )}
                    </div>

                    {entry.isProcessing && (
                      <div className="flex items-center gap-2 mt-2">
                        <Loader2 size={14} className="animate-spin text-[#4f5bd5]" />
                        <span className="text-xs text-[#64748b]">
                          {entry.processingStep}
                        </span>
                      </div>
                    )}

                    {entry.error && (
                      <div className="flex items-center gap-1.5 mt-2 text-xs text-red-500">
                        <AlertCircle size={12} /> {entry.error}
                      </div>
                    )}

                    {!entry.isProcessing && !entry.error && entry.llmResults && (
                      <div className="mt-2">
                        {(() => {
                          const last = entry.llmResults[entry.llmResults.length - 1]
                          if (!last) return null
                          const total = parseScore(last.marksAccumulatedOverMaxMarksAccumulated)
                          const pct = total ? Math.round((total[0] / total[1]) * 100) : null
                          const humanCount = entry.llmResults.filter((r) => r.humanReview).length
                          return (
                            <div className="flex items-center gap-3">
                              <span className="text-sm font-bold text-[#171c1f]">
                                {last.marksAccumulatedOverMaxMarksAccumulated}
                              </span>
                              {pct !== null && (
                                <span
                                  className={`text-xs font-medium px-1.5 py-0.5 rounded ${pct >= 50 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"}`}
                                >
                                  {pct}% {pct >= 50 ? "Pass" : "Fail"}
                                </span>
                              )}
                              {humanCount > 0 && (
                                <span className="text-xs text-amber-600 flex items-center gap-1">
                                  <AlertCircle size={11} /> {humanCount} review
                                </span>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Settings Modal */}
      <Modal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        title="Configure Prompts"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#444651] mb-1">
              OCR Prompt
            </label>
            <textarea
              value={ocrPrompt}
              onChange={(e) => setOcrPrompt(e.target.value)}
              rows={8}
              className="w-full border border-[#eaeef2] rounded-lg px-3 py-2 text-xs text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5] resize-none font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#444651] mb-1">
              LLM Grading Prompt
            </label>
            <textarea
              value={llmPrompt}
              onChange={(e) => setLlmPrompt(e.target.value)}
              rows={8}
              className="w-full border border-[#eaeef2] rounded-lg px-3 py-2 text-xs text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5] resize-none font-mono"
            />
          </div>
          <div className="flex justify-between">
            <button
              onClick={() => {
                setOcrPrompt(DEFAULT_OCR_PROMPT)
                setLlmPrompt(DEFAULT_LLM_PROMPT)
              }}
              className="text-xs text-[#64748b] hover:text-[#171c1f] transition-colors"
            >
              Reset to defaults
            </button>
            <button
              onClick={() => setShowSettings(false)}
              className="px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors"
            >
              Save
            </button>
          </div>
        </div>
      </Modal>

      {/* Grading Preview Modal */}
      {previewEntry && (
        <Modal
          open={!!previewEntry}
          onClose={() => setPreviewEntry(null)}
          title={`Results — ${previewEntry.studentName || previewEntry.id}`}
        >
          <div className="space-y-4">
            {previewEntry.annotatedImage && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewEntry.annotatedImage}
                alt="annotated exam"
                className="w-full rounded-lg border border-[#eaeef2]"
              />
            )}
            <div className="flex gap-2">
              <button
                disabled={!previewEntry.overlayImage}
                onClick={() =>
                  previewEntry.overlayImage &&
                  printOverlay(
                    previewEntry.overlayImage,
                    previewEntry.studentName || previewEntry.id,
                  )
                }
                className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Printer size={14} /> Print Overlay
              </button>
              <button
                onClick={() =>
                  downloadImage(
                    previewEntry.annotatedImage,
                    `graded-${previewEntry.studentId ?? previewEntry.id}.png`,
                  )
                }
                className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 text-sm rounded-lg border border-gray-200 text-[#444651] hover:bg-gray-50 transition-colors"
              >
                <Download size={14} /> Download
              </button>
            </div>
            {previewEntry.llmResults?.map((r) => (
              <div key={r.questionNumber} className="p-3 rounded-lg bg-[#f5f5fa]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-[#4f5bd5]">
                    Q{r.questionNumber}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#171c1f]">
                      {r.marksAwardedOverMaxMarks}
                    </span>
                    {r.humanReview && (
                      <span className="text-xs text-amber-600 flex items-center gap-1">
                        <AlertCircle size={11} /> Review
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-[#444651]">
                  <span className="font-medium">Answer:</span> {r.extractedAnswer}
                </p>
                <p className="text-xs text-[#64748b] mt-0.5">
                  <span className="font-medium text-[#444651]">Feedback:</span> {r.feedback}
                </p>
                <p className="text-xs text-[#64748b] mt-0.5">
                  Running total: {r.marksAccumulatedOverMaxMarksAccumulated}
                </p>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Human Review Modal */}
      {reviewEntry && (
        <Modal
          open={!!reviewEntry}
          onClose={() => setReviewEntry(null)}
          title={`Human Review — ${reviewEntry.label}`}
        >
          <div className="space-y-4">
            <p className="text-xs text-[#64748b] flex items-center gap-1.5">
              <ClipboardList size={12} /> Edit the marks or feedback below, then
              regenerate the annotated sheet.
            </p>

            {reviewEntry.ocrText && (
              <details className="rounded-lg bg-[#f5f5fa] p-3">
                <summary className="text-xs font-medium text-[#444651] cursor-pointer flex items-center gap-1.5">
                  <ScanText size={12} /> OCR Extracted Text
                </summary>
                <pre className="text-xs text-[#64748b] whitespace-pre-wrap break-words mt-2 max-h-40 overflow-auto">
                  {reviewEntry.ocrText}
                </pre>
              </details>
            )}

            <div className="space-y-3">
              {reviewEntry.llmResults.map((r, rIdx) => (
                <div key={r.questionNumber} className="p-3 rounded-lg border border-[#eaeef2]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-[#4f5bd5]">
                      Q{r.questionNumber}
                    </span>
                    {r.humanReview && (
                      <span className="text-xs text-amber-600 flex items-center gap-1">
                        <AlertCircle size={11} /> Flagged
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#444651] mb-2">
                    <span className="font-medium">Answer:</span> {r.extractedAnswer}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#64748b] mb-1">
                        Marks (awarded/max)
                      </label>
                      <input
                        value={r.marksAwardedOverMaxMarks}
                        onChange={(e) =>
                          setReviewEntry((prev) => {
                            if (!prev) return prev
                            const updated = prev.llmResults.map((item, i) =>
                              i === rIdx
                                ? { ...item, marksAwardedOverMaxMarks: e.target.value }
                                : item,
                            )
                            return { ...prev, llmResults: updated }
                          })
                        }
                        className="w-full border border-[#eaeef2] rounded-lg px-2 py-1.5 text-xs text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5]"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[10px] text-[#64748b] mb-1">
                        Feedback
                      </label>
                      <textarea
                        value={r.feedback}
                        rows={2}
                        onChange={(e) =>
                          setReviewEntry((prev) => {
                            if (!prev) return prev
                            const updated = prev.llmResults.map((item, i) =>
                              i === rIdx
                                ? { ...item, feedback: e.target.value }
                                : item,
                            )
                            return { ...prev, llmResults: updated }
                          })
                        }
                        className="w-full border border-[#eaeef2] rounded-lg px-2 py-1.5 text-xs text-[#171c1f] focus:outline-none focus:ring-2 focus:ring-[#4f5bd5] resize-none"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={regenerateFromReview}
              disabled={isRegenerating}
              className="w-full flex items-center justify-center gap-1.5 px-4 py-2 text-sm rounded-lg bg-[#4f5bd5] text-white font-medium hover:bg-[#3d4bc4] transition-colors disabled:opacity-60"
            >
              {isRegenerating ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Regenerating…
                </>
              ) : (
                <>
                  <RefreshCw size={14} /> Regenerate Annotations
                </>
              )}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
