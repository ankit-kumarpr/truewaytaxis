import { apiRequest } from './client'

function toQuery(params = {}) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    q.set(key, String(value))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const PAID_TO_OPTIONS = [
  { value: 'COMPANY', label: 'Company' },
  { value: 'DRIVER', label: 'Driver' },
]

export const PAYMENT_METHOD_OPTIONS = [
  { value: 'RAZORPAY', label: 'Razorpay' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Card' },
  { value: 'OTHER', label: 'Other' },
]

export const listAllPayments = (params = {}) =>
  apiRequest(`/admin/payments${toQuery(params)}`)

export const voidPayment = (id, body = {}) =>
  apiRequest(`/admin/payments/${id}/void`, { method: 'POST', body })
