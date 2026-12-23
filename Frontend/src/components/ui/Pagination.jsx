import { ChevronLeft, ChevronRight } from 'lucide-react'

export default function Pagination({ page, totalPages, onChange, total, pageSize }) {
  if (!total || total <= 0) return null

  const safePages = Math.max(1, totalPages || 1)
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-border">
      <p className="text-[12px] text-text-secondary">
        Showing <span className="font-medium text-text">{from}</span> to{' '}
        <span className="font-medium text-text">{to}</span> of{' '}
        <span className="font-medium text-text">{total}</span>
      </p>
      {safePages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onChange(page - 1)}
            className="btn btn-secondary btn-sm px-2"
          >
            <ChevronLeft size={14} />
          </button>
          {Array.from({ length: safePages }, (_, i) => i + 1)
            .filter((p) => p === 1 || p === safePages || Math.abs(p - page) <= 1)
            .reduce((acc, p, idx, arr) => {
              if (idx > 0 && p - arr[idx - 1] > 1) acc.push(`ellipsis-${p}`)
              acc.push(p)
              return acc
            }, [])
            .map((p) =>
              typeof p === 'string' ? (
                <span key={p} className="px-1 text-text-secondary text-[12px]">…</span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChange(p)}
                  className={`btn btn-sm min-w-[30px] px-2 ${
                    p === page ? 'btn-primary' : 'btn-secondary'
                  }`}
                >
                  {p}
                </button>
              )
            )}
          <button
            type="button"
            disabled={page >= safePages}
            onClick={() => onChange(page + 1)}
            className="btn btn-secondary btn-sm px-2"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
