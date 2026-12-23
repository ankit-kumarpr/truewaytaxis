import { apiRequest, API_URL, authFetch } from './client'

function toQuery(params = {}) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    q.set(key, String(value))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const listPaymentDetails = (params = {}) =>
  apiRequest(`/admin/accounts/payment-details${toQuery(params)}`)

export const searchPayableTrips = (params = {}) =>
  apiRequest(`/admin/accounts/trips/search${toQuery(params)}`)

export const listDriverPayouts = (params = {}) =>
  apiRequest(`/admin/accounts/driver-payments${toQuery(params)}`)

export const listCompleteReport = (params = {}) =>
  apiRequest(`/admin/accounts/complete-report${toQuery(params)}`)

export function buildDriverPayoutFormData(payload = {}) {
  const fd = new FormData()
  const {
    leadCode,
    amount,
    method,
    payoutType,
    reference,
    notes,
    paymentDate,
    proofFile,
  } = payload
  if (leadCode != null) fd.append('leadCode', String(leadCode))
  if (amount != null) fd.append('amount', String(amount))
  if (method != null) fd.append('method', method)
  if (payoutType != null) fd.append('payoutType', payoutType)
  if (reference != null) fd.append('reference', reference)
  if (notes != null) fd.append('notes', notes)
  if (paymentDate != null) fd.append('paymentDate', paymentDate)
  if (proofFile) fd.append('proof', proofFile)
  return fd
}

export const recordDriverPayout = (bodyOrFormData) =>
  apiRequest(`/admin/accounts/driver-payout`, { method: 'POST', body: bodyOrFormData })

export const updateDriverPayoutEntry = (bookingId, entryId, bodyOrFormData) =>
  apiRequest(`/admin/accounts/driver-payout/${bookingId}/entries/${entryId}`, {
    method: 'PUT',
    body: bodyOrFormData,
  })

export const unlockDriverPayout = (bookingId, body = {}) =>
  apiRequest(`/admin/accounts/driver-payout/${bookingId}/unlock`, {
    method: 'POST',
    body,
  })

async function downloadExport(path, params = {}, fallbackName) {
  const res = await authFetch(`${API_URL}${path}${toQuery(params)}`, {
    method: 'GET',
  })
  if (!res.ok) {
    const json = await res.json().catch(() => ({}))
    const err = new Error(json.message || 'Export failed')
    err.status = res.status
    throw err
  }
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const filename = match?.[1] || fallbackName
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return filename
}

export const exportPaymentDetailsExcel = (params = {}) =>
  downloadExport(
    '/admin/accounts/payment-details/export.xlsx',
    params,
    `payment-details-${new Date().toISOString().slice(0, 10)}.xlsx`
  )

export const exportPaymentDetailsPdf = (params = {}) =>
  downloadExport(
    '/admin/accounts/payment-details/export.pdf',
    params,
    `payment-details-${new Date().toISOString().slice(0, 10)}.pdf`
  )

export const exportCompleteReportExcel = (params = {}) =>
  downloadExport(
    '/admin/accounts/complete-report/export.xlsx',
    params,
    `accounts-complete-report-${new Date().toISOString().slice(0, 10)}.xlsx`
  )
