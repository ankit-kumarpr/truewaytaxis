export function formatCurrency(amount) {
  if (amount == null) return '—'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatDate(dateStr) {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Single date or compact multi-day range (e.g. "18–20 Dec 2026"). */
export function formatTravelRange(start, end) {
  if (!start && !end) return '—'
  if (!start) return formatDate(end)
  if (!end) return formatDate(start)
  const s = new Date(start)
  const e = new Date(end)
  if (Number.isNaN(s.getTime())) return formatDate(end)
  if (Number.isNaN(e.getTime())) return formatDate(start)
  const same =
    s.getFullYear() === e.getFullYear() &&
    s.getMonth() === e.getMonth() &&
    s.getDate() === e.getDate()
  if (same) return formatDate(start)
  const day = (d) => d.toLocaleDateString('en-IN', { day: '2-digit' })
  const monYear = (d) =>
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  const mon = (d) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    return `${day(s)}–${monYear(e)}`
  }
  if (s.getFullYear() === e.getFullYear()) {
    return `${mon(s)} – ${monYear(e)}`
  }
  return `${formatDate(start)} – ${formatDate(end)}`
}

/** Inclusive day count from start→end (min 1). */
export function calcTotalDays(start, end, fallback = 1) {
  if (!start || !end) return Math.max(1, Number(fallback) || 1)
  const s = new Date(start)
  const e = new Date(end)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return Math.max(1, Number(fallback) || 1)
  }
  const sUtc = Date.UTC(s.getFullYear(), s.getMonth(), s.getDate())
  const eUtc = Date.UTC(e.getFullYear(), e.getMonth(), e.getDate())
  return Math.max(1, Math.floor((eUtc - sUtc) / 86400000) + 1)
}

export function formatDateTime(dateStr) {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function generateId(prefix, existing = []) {
  const nums = existing
    .map((item) => parseInt(String(item.id).replace(/\D/g, ''), 10))
    .filter((n) => !Number.isNaN(n))
  const next = (nums.length ? Math.max(...nums) : 1000) + 1
  return `${prefix}-${next}`
}
