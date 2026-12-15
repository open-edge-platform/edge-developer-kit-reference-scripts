// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { NextRequest, NextResponse } from "next/server"
import fs from "fs"
import path from "path"

export const dynamic = "force-dynamic"

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"])
const MAX_FILE_BYTES = 20 * 1024 * 1024 // 20 MB

export async function GET(req: NextRequest) {
  const folder = req.nextUrl.searchParams.get("folder")?.trim()
  if (!folder) {
    return NextResponse.json({ error: "Missing folder parameter" }, { status: 400 })
  }

  // Resolve to absolute path and basic validation
  const resolved = path.resolve(folder)
  try {
    const stat = fs.statSync(resolved)
    if (!stat.isDirectory()) {
      return NextResponse.json({ error: "Path is not a directory" }, { status: 400 })
    }
  } catch {
    return NextResponse.json({ error: "Folder not found" }, { status: 404 })
  }

  const processedDir = path.join(resolved, ".scanned")
  try {
    if (!fs.existsSync(processedDir)) {
      fs.mkdirSync(processedDir, { recursive: true })
    }
  } catch {
    return NextResponse.json({ error: "Cannot create .scanned subfolder" }, { status: 500 })
  }

  let entries: string[]
  try {
    entries = fs.readdirSync(resolved)
  } catch {
    return NextResponse.json({ error: "Cannot read folder" }, { status: 500 })
  }

  const imageFiles: string[] = []
  for (const name of entries) {
    if (!IMAGE_EXTS.has(path.extname(name).toLowerCase())) continue
    try {
      const s = fs.statSync(path.join(resolved, name))
      if (s.isFile() && s.size <= MAX_FILE_BYTES) imageFiles.push(name)
    } catch {
      // skip unreadable entries
    }
  }

  const results: { name: string; data: string }[] = []
  for (const name of imageFiles) {
    const filePath = path.join(resolved, name)
    try {
      const buf = fs.readFileSync(filePath)
      const ext = path.extname(name).toLowerCase().replace(".", "")
      const mime = ext === "jpg" ? "jpeg" : ext
      results.push({ name, data: `data:image/${mime};base64,${buf.toString("base64")}` })
      fs.renameSync(filePath, path.join(processedDir, name))
    } catch {
      // skip files we can't read or move
    }
  }

  return NextResponse.json({ files: results })
}
