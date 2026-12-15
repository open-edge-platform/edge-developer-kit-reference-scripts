// Copyright (C) 2026 Intel Corporation
// SPDX-License-Identifier: Apache-2.0

import { Fragment } from "react"

export default function Pagination({
  filteredCount,
  pageSize,
  currentPage,
  totalPages,
  onPageChange,
}: {
  filteredCount: number
  pageSize: number
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
}) {
  const pageNumbers = Array.from(
    { length: totalPages },
    (_, i) => i + 1,
  ).filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)

  return (
    <div className="p-2 border-t border-[#c5c5d3]/30 bg-[#f0f4f8] flex justify-between items-center text-sm text-[#444651] rounded-b-xl">
      <span>
        {filteredCount === 0
          ? "No entries"
          : `Showing ${(currentPage - 1) * pageSize + 1}\u2013${Math.min(
              currentPage * pageSize,
              filteredCount,
            )} of ${filteredCount} entries`}
      </span>
      <div className="flex gap-1">
        <button
          className="px-2 py-1 border border-[#c5c5d3] rounded hover:bg-[#dfe3e7] disabled:opacity-50 text-sm"
          disabled={currentPage === 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        >
          Prev
        </button>
        {pageNumbers.map((page, i) => (
          <Fragment key={page}>
            {i > 0 && pageNumbers[i - 1] !== page - 1 && (
              <span className="px-2 py-1 text-sm select-none">\u2026</span>
            )}
            <button
              className={`px-2 py-1 border border-[#c5c5d3] rounded text-sm ${
                currentPage === page
                  ? "bg-[#00236f] text-white"
                  : "hover:bg-[#dfe3e7]"
              }`}
              onClick={() => onPageChange(page)}
            >
              {page}
            </button>
          </Fragment>
        ))}
        <button
          className="px-2 py-1 border border-[#c5c5d3] rounded hover:bg-[#dfe3e7] disabled:opacity-50 text-sm"
          disabled={currentPage === totalPages}
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
        >
          Next
        </button>
      </div>
    </div>
  )
}
