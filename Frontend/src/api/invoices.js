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

export const INVOICE_STATUSES = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'FINALIZED', label: 'Finalized' },
  { value: 'SENT', label: 'Sent' },
  { value: 'VOID', label: 'Void' },
]

/** All invoices across leads */
export const listAllInvoices = (params = {}) =>
  apiRequest(`/admin/invoices${toQuery(params)}`)
