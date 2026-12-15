// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { useRef, useState } from "react"
import { Plus, Save, Trash2, X } from "lucide-react"
import {
  compareStandardCodes,
  saveSubjectStandards,
  type CurriculumStandard,
} from "../../lib/studentStorage"
import { LEVELS } from "./entryUi"

interface Props {
  subject: string
  /** Standards currently in effect for the subject (own or general fallback) */
  initial: CurriculumStandard[]
  hasOwn: boolean
  /** The subject's list was edited in the app, overriding config/subjects.yml */
  isCustom: boolean
  onSaved: () => void | Promise<void>
  onCancel: () => void
}

type Row = CurriculumStandard & { key: number }

const inputCls =
  "w-full px-2 py-1.5 rounded border border-[#c5c5d3] text-sm text-[#171c1f] bg-white focus:border-[#00236f] focus:ring-1 focus:ring-[#00236f] outline-none"

// Rows with a blank code (just added) stay at the bottom
const byCode = (a: CurriculumStandard, b: CurriculumStandard) =>
  Number(!a.standardCode.trim()) - Number(!b.standardCode.trim()) ||
  compareStandardCodes(a.standardCode, b.standardCode)

/** Lets a teacher define the standard codes, descriptions and required levels of one subject. */
export default function StandardsEditor({
  subject,
  initial,
  hasOwn,
  isCustom,
  onSaved,
  onCancel,
}: Props) {
  const nextKey = useRef(0)
  const [rows, setRows] = useState<Row[]>(() =>
    [...initial].sort(byCode).map((s) => ({
      key: nextKey.current++,
      standardCode: s.standardCode,
      description: s.description,
      level: s.level,
    })),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const update = (key: number, patch: Partial<CurriculumStandard>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  // Re-order once the code is finished (on blur) so rows don't jump while typing
  const sortRows = () => setRows((prev) => [...prev].sort(byCode))

  const save = async (list: CurriculumStandard[]) => {
    const codes = list.map((r) => r.standardCode.trim())
    if (codes.some((c) => !c)) return setError("Every standard needs a code.")
    if (new Set(codes).size !== codes.length) return setError("Standard codes must be unique.")
    setSaving(true)
    setError("")
    try {
      await saveSubjectStandards(subject, [...list].sort(byCode))
      await onSaved()
    } catch {
      setError("Could not save — please try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-4 flex flex-col gap-3">
      <p className="text-xs text-[#505f76]">
        {isCustom ? (
          <>
            Editing the customised standards for <strong>{subject}</strong>. These override the
            defaults in <code>config/subjects.yml</code>.
          </>
        ) : hasOwn ? (
          <>
            <strong>{subject}</strong> uses the standards from <code>config/subjects.yml</code>.
            Saving creates a customised list that overrides them.
          </>
        ) : (
          <>
            <strong>{subject}</strong> currently uses the general standards. Saving creates its own
            list, starting from these.
          </>
        )}
      </p>
      <table className="w-full text-sm">
        <thead className="bg-[#f6fafe] text-xs uppercase tracking-wider text-[#444651]">
          <tr>
            <th className="text-left px-2 py-2 w-32">Code</th>
            <th className="text-left px-2 py-2">Description</th>
            <th className="text-left px-2 py-2 w-24">Req. level</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-[#eaeef2]">
              <td className="px-2 py-1.5">
                <input
                  value={r.standardCode}
                  onChange={(e) => update(r.key, { standardCode: e.target.value })}
                  onBlur={sortRows}
                  className={`${inputCls} font-mono`}
                  aria-label="Standard code"
                />
              </td>
              <td className="px-2 py-1.5">
                <input
                  value={r.description}
                  onChange={(e) => update(r.key, { description: e.target.value })}
                  className={inputCls}
                  aria-label="Standard description"
                />
              </td>
              <td className="px-2 py-1.5">
                <select
                  value={r.level}
                  onChange={(e) => update(r.key, { level: e.target.value })}
                  className={inputCls}
                  aria-label="Required level"
                >
                  {LEVELS.map((lv) => (
                    <option key={lv}>{lv}</option>
                  ))}
                </select>
              </td>
              <td className="px-2 py-1.5">
                <button
                  onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
                  className="p-1.5 rounded text-[#ba1a1a] hover:bg-[#ffdad6]"
                  aria-label="Remove standard"
                >
                  <Trash2 size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() =>
            setRows((prev) => [
              ...prev,
              { key: nextKey.current++, standardCode: "", description: "", level: "L1" },
            ])
          }
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#eaeef2] text-[#505f76] text-xs font-semibold hover:bg-[#dfe3e7]"
        >
          <Plus size={14} /> Add standard
        </button>
        {error && <span className="text-xs font-semibold text-[#ba1a1a]">{error}</span>}
        <div className="ml-auto flex items-center gap-2">
          {isCustom && (
            <button
              onClick={() => save([])}
              disabled={saving}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#ba1a1a] hover:bg-[#ffdad6] disabled:opacity-50"
            >
              Reset to config defaults
            </button>
          )}
          <button
            onClick={onCancel}
            disabled={saving}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#505f76] hover:bg-[#eaeef2] disabled:opacity-50"
          >
            <X size={14} /> Cancel
          </button>
          <button
            onClick={() => save(rows)}
            disabled={saving || rows.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00236f] text-white text-sm font-semibold hover:bg-[#1e3a8a] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Save size={16} /> {saving ? "Saving…" : "Save standards list"}
          </button>
        </div>
      </div>
    </div>
  )
}
