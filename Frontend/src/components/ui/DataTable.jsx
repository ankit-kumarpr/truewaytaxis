import { useState } from 'react'
import { MoreHorizontal, ChevronUp, ChevronDown, Eye, Pencil, Trash2 } from 'lucide-react'
import EmptyState from './EmptyState'
import Pagination from './Pagination'

export default function DataTable({
  columns,
  data,
  pageSize = 8,
  onView,
  onEdit,
  onDelete,
  selectable = false,
  selected = [],
  onSelect,
  onSelectAll,
  emptyTitle,
  emptyDescription,
  rowKey = 'id',
}) {
  const [page, setPage] = useState(1)
  const [sortKey, setSortKey] = useState(null)
  const [sortDir, setSortDir] = useState('asc')
  const [openMenu, setOpenMenu] = useState(null)

  const sorted = [...data].sort((a, b) => {
    if (!sortKey) return 0
    const av = a[sortKey]
    const bv = b[sortKey]
    if (av == null) return 1
    if (bv == null) return -1
    if (typeof av === 'number') return sortDir === 'asc' ? av - bv : bv - av
    return sortDir === 'asc'
      ? String(av).localeCompare(String(bv))
      : String(bv).localeCompare(String(av))
  })

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pageData = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const handleSort = (key) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const hasActions = onView || onEdit || onDelete

  if (data.length === 0) {
    return (
      <div className="card">
        <EmptyState title={emptyTitle} description={emptyDescription} />
      </div>
    )
  }

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px]">
          <thead>
            <tr className="border-b border-border bg-surface-muted">
              {selectable && (
                <th className="w-10 px-4 py-2.5">
                  <input
                    type="checkbox"
                    checked={selected.length === data.length && data.length > 0}
                    onChange={(e) => onSelectAll?.(e.target.checked)}
                    className="rounded border-border"
                  />
                </th>
              )}
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-2.5 text-left text-[11px] font-semibold text-text-secondary uppercase tracking-wide ${
                    col.sortable ? 'cursor-pointer select-none hover:text-text' : ''
                  }`}
                  onClick={() => col.sortable && handleSort(col.key)}
                >
                  <span className="inline-flex items-center gap-1">
                    {col.label}
                    {col.sortable && sortKey === col.key && (
                      sortDir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />
                    )}
                  </span>
                </th>
              ))}
              {hasActions && (
                <th className="px-4 py-2.5 text-right text-[11px] font-semibold text-text-secondary uppercase tracking-wide w-16">
                  Action
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {pageData.map((row) => (
              <tr key={row[rowKey]} className="border-b border-border last:border-0 hover:bg-surface-muted transition-colors">
                {selectable && (
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selected.includes(row[rowKey])}
                      onChange={() => onSelect?.(row[rowKey])}
                      className="rounded border-border"
                    />
                  </td>
                )}
                {columns.map((col) => (
                  <td key={col.key} className="px-4 py-3 text-[13px] text-text">
                    {col.render ? col.render(row) : row[col.key]}
                  </td>
                ))}
                {hasActions && (
                  <td className="px-4 py-3 text-right relative">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm px-1.5"
                      onClick={() => setOpenMenu(openMenu === row[rowKey] ? null : row[rowKey])}
                    >
                      <MoreHorizontal size={16} />
                    </button>
                    {openMenu === row[rowKey] && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setOpenMenu(null)} />
                        <div className="absolute right-4 top-10 z-20 bg-white border border-border rounded-lg shadow-lg py-1 min-w-[130px]">
                          {onView && (
                            <button
                              type="button"
                              className="w-full flex items-center gap-2 px-3 py-2 text-[12px] text-text hover:bg-bg"
                              onClick={() => { onView(row); setOpenMenu(null) }}
                            >
                              <Eye size={13} /> View
                            </button>
                          )}
                          {onEdit && (
                            <button
                              type="button"
                              className="w-full flex items-center gap-2 px-3 py-2 text-[12px] text-text hover:bg-bg"
                              onClick={() => { onEdit(row); setOpenMenu(null) }}
                            >
                              <Pencil size={13} /> Edit
                            </button>
                          )}
                          {onDelete && (
                            <button
                              type="button"
                              className="w-full flex items-center gap-2 px-3 py-2 text-[12px] text-danger hover:bg-danger-bg"
                              onClick={() => { onDelete(row); setOpenMenu(null) }}
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        page={currentPage}
        totalPages={totalPages}
        onChange={setPage}
        total={sorted.length}
        pageSize={pageSize}
      />
    </div>
  )
}
