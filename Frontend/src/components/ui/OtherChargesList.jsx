import { formatCurrency } from '../../utils/format'
import { hydrateOtherChargeItems, sumOtherChargeItems } from '../../utils/otherCharges'

/** Read-only named other charges. Legacy amount-only shows as Other. */
export default function OtherChargesList({ items, fallbackAmount, empty = '—' }) {
  const rows = hydrateOtherChargeItems(items, fallbackAmount)
  if (!rows.length) return empty
  const total = sumOtherChargeItems(rows)
  return (
    <div className="space-y-0.5">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center justify-between gap-3 text-[12px]">
          <span className="text-text-secondary">{row.name || 'Other'}</span>
          <span className="font-medium tabular-nums text-text">{formatCurrency(row.amount)}</span>
        </div>
      ))}
      {rows.length > 1 ? (
        <div className="flex items-center justify-between gap-3 text-[12px] pt-0.5">
          <span className="text-text-secondary">Other total</span>
          <span className="font-medium tabular-nums text-text">{formatCurrency(total)}</span>
        </div>
      ) : null}
    </div>
  )
}
