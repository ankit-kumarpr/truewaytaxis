import { Plus, Trash2 } from 'lucide-react'
import { formatCurrency } from '../../utils/format'
import {
  newOtherChargeRow,
  sumOtherChargeItems,
} from '../../utils/otherCharges'

/**
 * Named other charges. Each item is a Name + Amount pair.
 * Grid layout keeps .form-input (width 100%) from crushing the name field.
 */
export default function OtherChargesEditor({
  items = [],
  onChange,
  disabled = false,
  compact = false,
  showTitle = true,
}) {
  const rows = Array.isArray(items) ? items : []
  const total = sumOtherChargeItems(rows)

  const updateRow = (key, patch) => {
    onChange?.(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  const removeRow = (key) => {
    onChange?.(rows.filter((r) => r.key !== key))
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {showTitle ? (
          <p
            className={
              compact
                ? 'text-[10px] font-medium uppercase tracking-wide text-text-secondary'
                : 'text-[12px] font-medium text-text'
            }
          >
            Other charges
          </p>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={disabled}
          onClick={() => onChange?.([...rows, newOtherChargeRow()])}
        >
          <Plus size={13} /> Add
        </button>
      </div>

      {rows.length ? (
        <div
          className={`grid gap-2 ${
            compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
          }`}
        >
          {rows.map((row, idx) => (
            <div
              key={row.key}
              className="rounded-lg border border-border bg-surface-muted/40 p-2"
            >
              <div className="grid grid-cols-[1fr_92px_32px] gap-1.5 items-end">
                <label className="min-w-0">
                  <span className="mb-0.5 block text-[10px] font-medium uppercase tracking-wide text-text-secondary">
                    Charge {idx + 1}
                  </span>
                  <input
                    className="form-input !h-[34px] !px-2.5 text-[12px]"
                    placeholder="e.g. Night halt"
                    value={row.name}
                    disabled={disabled}
                    onChange={(e) => updateRow(row.key, { name: e.target.value })}
                  />
                </label>
                <label className="min-w-0">
                  <span className="mb-0.5 block text-[10px] font-medium uppercase tracking-wide text-text-secondary">
                    Amount
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="form-input !h-[34px] !px-2 text-[12px] tabular-nums"
                    placeholder="0"
                    value={row.amount}
                    disabled={disabled}
                    onChange={(e) => updateRow(row.key, { amount: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm !h-[34px] !w-8 !px-0 text-text-secondary"
                  disabled={disabled}
                  title="Remove"
                  onClick={() => removeRow(row.key)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[12px] text-text-secondary">
          Click Add, then enter the charge name and amount.
        </p>
      )}

      {total > 0 ? (
        <p className="text-[12px] text-text-secondary tabular-nums">
          Other total {formatCurrency(total)}
        </p>
      ) : null}
    </div>
  )
}
