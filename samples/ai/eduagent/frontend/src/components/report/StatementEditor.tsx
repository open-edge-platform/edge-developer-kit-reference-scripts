// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { AlertCircle, AlertTriangle, Plus, Trash2, X } from "lucide-react"
import type {
  ActionStatement,
  EvidenceFact,
  Owner,
  ReportCheck,
  Statement,
} from "../../lib/reportEvidence"

export type FactMap = Map<string, EvidenceFact>

export function EvidenceChip({
  id,
  facts,
  onRemove,
}: {
  id: string
  facts: FactMap
  onRemove?: () => void
}) {
  const fact = facts.get(id)
  return (
    <span
      title={
        fact
          ? `${fact.label}: ${fact.value}${fact.detail ? ` (${fact.detail})` : ""}`
          : "Not found in the evidence snapshot"
      }
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-mono ${
        fact ? "bg-[#dbe4ff] text-[#00236f]" : "bg-[#ffdad6] text-[#93000a]"
      }`}
    >
      {id}
      {fact && <span className="font-sans text-[#444651]">{fact.value}</span>}
      {onRemove && (
        <button
          onClick={onRemove}
          className="hover:text-[#93000a]"
          aria-label={`Remove evidence ${id}`}
        >
          <X size={10} />
        </button>
      )}
    </span>
  )
}

function CheckMessages({ checks }: { checks: ReportCheck[] }) {
  if (!checks.length) return null
  return (
    <ul className="mt-1 space-y-0.5">
      {checks.map((c, i) => (
        <li
          key={i}
          className={`flex items-start gap-1 text-xs ${
            c.level === "error" ? "text-[#93000a]" : "text-[#8a4b00]"
          }`}
        >
          {c.level === "error" ? (
            <AlertCircle size={12} className="mt-0.5 shrink-0" />
          ) : (
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
          )}
          {c.message}
        </li>
      ))}
    </ul>
  )
}

const OWNER_LABELS: Record<Owner, string> = {
  teacher: "Teacher",
  student: "Student",
  parent: "Parent",
}

export function StatementEditor({
  statement,
  onChange,
  onRemove,
  facts,
  checks,
  readOnly,
  placeholder,
  emphasis,
}: {
  statement: Statement | ActionStatement
  onChange: (s: Statement | ActionStatement) => void
  onRemove?: () => void
  facts: FactMap
  checks: ReportCheck[]
  readOnly: boolean
  placeholder?: string
  emphasis?: boolean
}) {
  const owner = "owner" in statement ? statement.owner : undefined
  const available = [...facts.values()].filter((f) => !statement.evidence.includes(f.id))
  const border = checks.some((c) => c.level === "error")
    ? "border-[#ba1a1a]"
    : checks.length
      ? "border-[#f39461]"
      : "border-[#dfe3e7]"

  if (readOnly) {
    return (
      <div className="space-y-1">
        <p className={`text-sm text-[#171c1f] leading-relaxed ${emphasis ? "font-semibold" : ""}`}>
          {owner && (
            <span className="mr-1.5 rounded bg-[#eaeef2] px-1.5 py-0.5 text-[11px] font-semibold text-[#444651]">
              {OWNER_LABELS[owner]}
            </span>
          )}
          {statement.text}
        </p>
        {statement.evidence.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {statement.evidence.map((id) => (
              <EvidenceChip key={id} id={id} facts={facts} />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className={`rounded-lg border ${border} bg-white p-2 space-y-1.5`}>
      <div className="flex items-start gap-2">
        {owner && (
          <select
            value={owner}
            onChange={(e) => onChange({ ...statement, owner: e.target.value as Owner })}
            className="shrink-0 rounded border border-[#c5c5d3] bg-[#f6fafe] px-1 py-1 text-xs text-[#171c1f]"
            aria-label="Who does this"
          >
            {(Object.keys(OWNER_LABELS) as Owner[]).map((o) => (
              <option key={o} value={o}>
                {OWNER_LABELS[o]}
              </option>
            ))}
          </select>
        )}
        <textarea
          value={statement.text}
          placeholder={placeholder}
          rows={Math.max(2, Math.ceil(statement.text.length / 85))}
          onChange={(e) => onChange({ ...statement, text: e.target.value })}
          className={`w-full resize-y rounded border-0 bg-transparent p-1 text-sm text-[#171c1f] outline-none focus:ring-1 focus:ring-[#00236f] ${
            emphasis ? "font-semibold" : ""
          }`}
        />
        {onRemove && (
          <button
            onClick={onRemove}
            className="shrink-0 p-1 text-[#757682] hover:text-[#ba1a1a]"
            title="Remove statement"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1 px-1">
        {statement.evidence.map((id) => (
          <EvidenceChip
            key={id}
            id={id}
            facts={facts}
            onRemove={() =>
              onChange({ ...statement, evidence: statement.evidence.filter((e) => e !== id) })
            }
          />
        ))}
        {available.length > 0 && (
          <select
            value=""
            onChange={(e) =>
              e.target.value &&
              onChange({ ...statement, evidence: [...statement.evidence, e.target.value] })
            }
            className="rounded border border-dashed border-[#c5c5d3] bg-transparent px-1 py-0.5 text-[11px] text-[#444651]"
            aria-label="Link evidence"
          >
            <option value="">+ link evidence</option>
            {available.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id} · {f.label}: {f.value}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="px-1">
        <CheckMessages checks={checks} />
      </div>
    </div>
  )
}

export function StatementList<T extends Statement>({
  title,
  hint,
  items,
  onChange,
  facts,
  checks,
  readOnly,
  newItem,
}: {
  title: string
  hint?: string
  items: T[]
  onChange: (items: T[]) => void
  facts: FactMap
  checks: ReportCheck[]
  readOnly: boolean
  newItem: () => T
}) {
  if (readOnly && !items.length) return null
  return (
    <section className="space-y-2">
      <div>
        <h5 className="text-xs font-semibold tracking-widest uppercase text-[#444651]">{title}</h5>
        {hint && !readOnly && <p className="text-xs text-[#757682]">{hint}</p>}
      </div>
      {items.map((item, i) => (
        <StatementEditor
          key={i}
          statement={item}
          onChange={(s) => onChange(items.map((x, j) => (j === i ? (s as T) : x)))}
          onRemove={() => onChange(items.filter((_, j) => j !== i))}
          facts={facts}
          checks={checks.filter((c) => c.index === i)}
          readOnly={readOnly}
        />
      ))}
      {!readOnly && (
        <button
          onClick={() => onChange([...items, newItem()])}
          className="flex items-center gap-1 text-xs font-semibold text-[#00236f] hover:underline"
        >
          <Plus size={12} /> Add
        </button>
      )}
    </section>
  )
}
