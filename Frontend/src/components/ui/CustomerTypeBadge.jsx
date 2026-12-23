import { Link } from 'react-router-dom'
import { CUSTOMER_TYPES } from '../../api/customers'

/** B2B = blue, Verified = green, Normal (UNVERIFIED) = yellow — solid badges */
export const CUSTOMER_TYPE_BADGE_CLASS = {
  B2B: 'bg-blue-700 text-white ring-blue-800/40',
  VERIFIED: 'bg-emerald-700 text-white ring-emerald-800/40',
  UNVERIFIED: 'bg-yellow-400 text-yellow-950 ring-yellow-500/50',
}

export function customerTypeBadgeClass(type) {
  const key = String(type || 'UNVERIFIED').toUpperCase()
  return CUSTOMER_TYPE_BADGE_CLASS[key] || CUSTOMER_TYPE_BADGE_CLASS.UNVERIFIED
}

export function customerTypeLabel(type) {
  const key = String(type || '').toUpperCase()
  if (!key) return 'Normal'
  return CUSTOMER_TYPES.find((t) => t.value === key)?.label || key
}

/**
 * Customer type badge — B2B blue, Verified green, Normal yellow.
 */
export default function CustomerTypeBadge({
  type,
  label,
  prefix = '',
  to,
  className = '',
  size = 'md',
  title,
}) {
  const key = String(type || 'UNVERIFIED').toUpperCase()
  const text = label || customerTypeLabel(key)
  const sizeCls =
    size === 'sm'
      ? 'px-1 py-0.5 text-[9px]'
      : size === 'xs'
        ? 'px-1.5 py-0.5 text-[10px]'
        : 'px-2 py-0.5 text-[11px]'

  const cls = `inline-flex max-w-full items-center rounded-md ${sizeCls} font-semibold ring-1 ring-inset truncate ${customerTypeBadgeClass(key)} ${className}`
  const content = prefix ? `${prefix}${text}` : text
  const tip = title || text

  if (to) {
    return (
      <Link to={to} className={cls} title={tip}>
        {content}
      </Link>
    )
  }

  return (
    <span className={cls} title={tip}>
      {content}
    </span>
  )
}
