const STYLES = {
  // Org / staff (backend enums: ACTIVE, INACTIVE, BLOCKED)
  active: 'bg-success-bg text-success ring-success/25',
  inactive: 'bg-danger-bg text-danger ring-danger/25',
  blocked: 'bg-danger-bg text-danger ring-danger/40',

  // Leads
  new: 'bg-info-bg text-info ring-info/25',
  follow_up: 'bg-primary-light text-primary ring-primary/25',
  quotation_sent: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  quotation_accepted: 'bg-success-bg text-success ring-success/25',
  lost: 'bg-[#F3F4F6] text-[#6B7280] ring-[#E5E7EB]',
  draft: 'bg-[#F3F4F6] text-[#6B7280] ring-[#E5E7EB]',
  sent: 'bg-info-bg text-info ring-info/25',
  accepted: 'bg-success-bg text-success ring-success/25',
  overdue: 'bg-danger-bg text-danger ring-danger/30',
  missed: 'bg-danger-bg text-danger ring-danger/25',
  rescheduled: 'bg-warning-bg text-warning ring-warning/25',
  partially_paid: 'bg-warning-bg text-warning ring-warning/30',
  'partially paid': 'bg-warning-bg text-warning ring-warning/30',

  // Bookings / trips
  confirmed: 'bg-success-bg text-success ring-success/25',
  pending: 'bg-warning-bg text-warning ring-warning/25',
  completed: 'bg-info-bg text-info ring-info/25',
  cancelled: 'bg-danger-bg text-danger ring-danger/25',
  scheduled: 'bg-primary-light text-primary ring-primary/25',
  unassigned: 'bg-warning-bg text-warning ring-warning/25',
  assigned: 'bg-success-bg text-success ring-success/25',
  trip_started: 'bg-info-bg text-info ring-info/25',
  completed: 'bg-success-bg text-success ring-success/25',

  // Drivers / vehicles
  available: 'bg-success-bg text-success ring-success/25',
  free: 'bg-success-bg text-success ring-success/25',
  busy: 'bg-warning-bg text-warning ring-warning/30',
  'on trip': 'bg-info-bg text-info ring-info/25',
  'off duty': 'bg-warning-bg text-warning ring-warning/25',
  maintenance: 'bg-warning-bg text-warning ring-warning/30',
  seasonal: 'bg-info-bg text-info ring-info/25',
  verified: 'bg-emerald-700 text-white ring-emerald-800/40',
  unverified: 'bg-amber-600 text-white ring-amber-700/40',
  b2b: 'bg-blue-700 text-white ring-blue-800/40',
  rejected: 'bg-danger-bg text-danger ring-danger/25',

  // Payments / invoices
  paid: 'bg-success-bg text-success ring-success/25',
  unpaid: 'bg-danger-bg text-danger ring-danger/25',
  partial: 'bg-warning-bg text-warning ring-warning/25',
  refunded: 'bg-[#F3F4F6] text-[#6B7280] ring-[#E5E7EB]',
  success: 'bg-success-bg text-success ring-success/25',
  failed: 'bg-danger-bg text-danger ring-danger/25',
}

const DOTS = {
  active: 'bg-success',
  inactive: 'bg-danger',
  blocked: 'bg-danger',
  new: 'bg-info',
  follow_up: 'bg-primary',
  quotation_sent: 'bg-info',
  quotation_accepted: 'bg-success',
  lost: 'bg-[#9CA3AF]',
  draft: 'bg-[#9CA3AF]',
  sent: 'bg-info',
  accepted: 'bg-success',
  overdue: 'bg-danger',
  missed: 'bg-danger',
  rescheduled: 'bg-warning',
  partially_paid: 'bg-warning',
  'partially paid': 'bg-warning',
  confirmed: 'bg-success',
  pending: 'bg-warning',
  completed: 'bg-info',
  cancelled: 'bg-danger',
  scheduled: 'bg-primary',
  unassigned: 'bg-warning',
  assigned: 'bg-success',
  trip_started: 'bg-info',
  completed: 'bg-success',
  available: 'bg-success',
  free: 'bg-success',
  busy: 'bg-warning',
  'on trip': 'bg-info',
  'off duty': 'bg-warning',
  maintenance: 'bg-warning',
  seasonal: 'bg-info',
  verified: 'bg-white',
  unverified: 'bg-white',
  b2b: 'bg-white',
  rejected: 'bg-danger',
  paid: 'bg-success',
  unpaid: 'bg-danger',
  partial: 'bg-warning',
  refunded: 'bg-[#9CA3AF]',
  success: 'bg-success',
  failed: 'bg-danger',
}

const FALLBACK = 'bg-[#F3F4F6] text-[#6B7280] ring-[#E5E7EB]'
const FALLBACK_DOT = 'bg-[#9CA3AF]'

function formatLabel(status) {
  if (!status) return '—'
  const raw = String(status)
  // ACTIVE → Active (keep ALL-CAPS enums readable)
  if (/^[A-Z0-9_\s-]+$/.test(raw) && raw === raw.toUpperCase()) {
    return raw
      .toLowerCase()
      .split(/[\s_-]+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  }
  return raw
}

export default function StatusBadge({ status, className = '' }) {
  const key = String(status || '').trim().toLowerCase()
  const style = STYLES[key] || FALLBACK
  const dot = DOTS[key] || FALLBACK_DOT

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ring-1 ring-inset max-w-full min-w-0 ${style} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
      <span className="truncate">{formatLabel(status)}</span>
    </span>
  )
}
