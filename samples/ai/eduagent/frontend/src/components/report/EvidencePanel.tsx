// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

"use client"

import { ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react"
import {
  countEdits,
  periodLabel,
  renderTeacherText,
  statementsOf,
  type ReportContent,
  type ReportRecord,
} from "../../lib/reportEvidence"

const DOMAIN_LABELS: Record<string, string> = {
  attendance: "Attendance",
  behaviour: "Behaviour",
  mastery: "Mastery",
  exam: "Exams",
  observation: "Observations",
  class: "Class comparison",
  previous: "Previous report",
}

function fmt(iso: string | null | undefined) {
  return iso
    ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "-"
}

function renderParentText(c: ReportContent) {
  const p = c.parent
  const lines = [p.headline.text]
  for (const [title, list] of [
    ["Strengths", p.strengths],
    ["Working on together", p.focus],
    ["Help at home", p.home],
  ] as const) {
    if (list.length) lines.push("", title, ...list.map((s) => `- ${s.text}`))
  }
  return lines.join("\n")
}

export default function EvidencePanel({ report, content }: { report: ReportRecord; content: ReportContent }) {
  const evidence = report.evidence
  if (!evidence) return null

  const citations = new Map<string, number>()
  for (const ref of statementsOf(content))
    for (const id of ref.statement.evidence) citations.set(id, (citations.get(id) ?? 0) + 1)
  const edits = countEdits(report.aiDraft, content)
  const domains = [...new Set(evidence.facts.map((f) => f.domain))]

  const integrity = {
    verified: { icon: ShieldCheck, cls: "bg-[#dcfce7] text-[#14532d]", text: "Fingerprints match: the stored data has not changed since it was captured" + (report.status === "approved" ? " and approved." : ".") },
    modified: { icon: ShieldAlert, cls: "bg-[#ffdad6] text-[#410002]", text: "Fingerprint mismatch: stored data was changed after it was captured. Regenerate the report." },
    unavailable: { icon: ShieldQuestion, cls: "bg-[#eaeef2] text-[#444651]", text: "No fingerprint recorded for this report." },
  }[report.integrity]
  const Icon = integrity.icon

  return (
    <div className="space-y-4 text-sm">
      <div className={`flex items-start gap-2 rounded-lg p-3 ${integrity.cls}`}>
        <Icon size={16} className="mt-0.5 shrink-0" />
        <div>
          <p className="font-semibold">{integrity.text}</p>
          <p className="text-xs opacity-80">
            Snapshot captured {fmt(evidence.capturedAt)} · period {periodLabel(evidence.period, "english")}
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-xs">
        <dt className="text-[#757682]">Evidence SHA-256</dt>
        <dd className="font-mono break-all">{report.evidenceHash ?? "-"}</dd>
        {report.approvalHash && (
          <>
            <dt className="text-[#757682]">Approval SHA-256</dt>
            <dd className="font-mono break-all">{report.approvalHash}</dd>
          </>
        )}
        <dt className="text-[#757682]">Drafting model</dt>
        <dd>{report.model ?? "-"}</dd>
        <dt className="text-[#757682]">Teacher edits</dt>
        <dd>
          {edits.edited} of {edits.total} statements changed from the AI draft
        </dd>
        {report.status === "approved" && (
          <>
            <dt className="text-[#757682]">Approved</dt>
            <dd>
              {fmt(report.approvedAt)} by {report.approvedBy ?? "-"}
              {report.approvedWithIssues ? ` · ${report.approvedWithIssues} unresolved check(s) accepted` : ""}
            </dd>
          </>
        )}
      </dl>

      {domains.map((domain) => (
        <div key={domain}>
          <h5 className="mb-1 text-xs font-semibold tracking-widest uppercase text-[#444651]">
            {DOMAIN_LABELS[domain] ?? domain}
          </h5>
          <div className="overflow-x-auto rounded-lg border border-[#dfe3e7] bg-white">
            <table className="w-full text-xs">
              <thead className="bg-[#f0f4f8] text-left text-[#444651]">
                <tr>
                  <th className="px-2 py-1 font-semibold">ID</th>
                  <th className="px-2 py-1 font-semibold">Item</th>
                  <th className="px-2 py-1 font-semibold">Value</th>
                  <th className="px-2 py-1 font-semibold">Detail</th>
                  <th className="px-2 py-1 font-semibold">Source</th>
                  <th className="px-2 py-1 font-semibold text-right">Cited</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eaeef2]">
                {evidence.facts
                  .filter((f) => f.domain === domain)
                  .map((f) => (
                    <tr key={f.id}>
                      <td className="px-2 py-1 font-mono text-[#00236f]">{f.id}</td>
                      <td className="px-2 py-1">{f.label}</td>
                      <td className="px-2 py-1 font-semibold">{f.value}</td>
                      <td className="px-2 py-1 text-[#444651]">{f.detail}</td>
                      <td className="px-2 py-1 text-[#757682]">{f.source}</td>
                      <td className="px-2 py-1 text-right">{citations.get(f.id) ?? 0}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {report.aiDraft && (
        <details className="rounded-lg border border-[#dfe3e7] bg-white p-3">
          <summary className="cursor-pointer text-xs font-semibold text-[#444651]">
            Original AI draft (before teacher edits)
          </summary>
          <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-3">
            <pre className="whitespace-pre-wrap font-sans text-xs text-[#444651]">{renderTeacherText(report.aiDraft)}</pre>
            <pre className="whitespace-pre-wrap font-sans text-xs text-[#444651]">{renderParentText(report.aiDraft)}</pre>
          </div>
        </details>
      )}
    </div>
  )
}
