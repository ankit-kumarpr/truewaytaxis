import { apiRequest, API_URL, authFetch } from './client'
import { downloadListExport } from './exportDownload'

export const LEAD_SOURCES = [
  { value: 'CALL', label: 'Call' },
  { value: 'WEBSITE', label: 'Website' },
  { value: 'META', label: 'Meta' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'DIRECT', label: 'Direct' },
  { value: 'EMAIL', label: 'Email' },
]

export const LEAD_STATUSES = [
  { value: 'NEW', label: 'New' },
  { value: 'FOLLOW_UP', label: 'Follow Up' },
  { value: 'QUOTATION_SENT', label: 'Quotation Sent' },
  { value: 'QUOTATION_ACCEPTED', label: 'Quotation Accepted' },
  { value: 'UNASSIGNED', label: 'Unassigned' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'TRIP_STARTED', label: 'Assigned' }, // legacy — trip-start step removed
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'LOST', label: 'Lost' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

/** Client-side quotation totals (server validates on save). */
export function calcQuotationTotals({
  baseFare = 0,
  gstPercent = 0,
  discount = 0,
  additionalCharges = 0,
  tollCharges = 0,
  parkingCharges = 0,
  otherCharges = 0,
} = {}) {
  const base = Math.max(0, Number(baseFare) || 0)
  const gstP = Math.min(100, Math.max(0, Number(gstPercent) || 0))
  const disc = Math.max(0, Number(discount) || 0)
  const toll = Math.max(0, Number(tollCharges) || 0)
  const parking = Math.max(0, Number(parkingCharges) || 0)
  const other = Math.max(0, Number(otherCharges) || 0)
  const breakdownSum = Math.round((toll + parking + other) * 100) / 100
  const add =
    toll > 0 || parking > 0 || other > 0
      ? breakdownSum
      : Math.max(0, Number(additionalCharges) || 0)
  const gstAmount = Math.round(((base * gstP) / 100) * 100) / 100
  const grandTotal = Math.round((base + gstAmount - disc + add) * 100) / 100
  return {
    baseFare: base,
    gstPercent: gstP,
    gstAmount,
    discount: disc,
    tollCharges: toll,
    parkingCharges: parking,
    otherCharges: other,
    additionalCharges: add,
    grandTotal: Math.max(0, grandTotal),
  }
}

export const convertLead = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/convert`, { method: 'POST', body })

function toQuery(params = {}) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    q.set(key, String(value))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const listLeads = (params = {}, options = {}) =>
  apiRequest(`/admin/leads/list${toQuery(params)}`, options)

export const exportLeadsExcel = (params = {}) =>
  downloadListExport('/admin/leads/export.xlsx', params, 'leads.xlsx')

export const exportLeadsPdf = (params = {}) =>
  downloadListExport('/admin/leads/export.pdf', params, 'leads.pdf')

export const getLead = (code) =>
  apiRequest(`/admin/leads/details/${code}`)

export const createLead = (body) =>
  apiRequest('/admin/leads/create', { method: 'POST', body })

export const checkLeadDuplicates = (params = {}) =>
  apiRequest(`/admin/leads/check-duplicates${toQuery(params)}`)

export const updateLead = (code, body) =>
  apiRequest(`/admin/leads/update/${code}`, { method: 'PATCH', body })

export const deleteLead = (code) =>
  apiRequest(`/admin/leads/${code}`, { method: 'DELETE' })

export const changeLeadStatus = (code, { status, reason, notes } = {}) =>
  apiRequest(`/admin/leads/${code}/status`, {
    method: 'PATCH',
    body: { status, reason, notes },
  })

export const getLeadStats = () => apiRequest('/admin/leads/stats')

export const getLeadActivity = (code, params = {}) =>
  apiRequest(`/admin/leads/${code}/activity${toQuery(params)}`)

// Follow-ups
export const listFollowUps = (code, params = {}) =>
  apiRequest(`/admin/leads/${code}/follow-ups${toQuery(params)}`)

export const createFollowUp = (code, body) =>
  apiRequest(`/admin/leads/${code}/follow-ups`, { method: 'POST', body })

export const updateFollowUp = (code, followUpId, body) =>
  apiRequest(`/admin/leads/${code}/follow-ups/${followUpId}`, { method: 'PATCH', body })

export const deleteFollowUp = (code, followUpId) =>
  apiRequest(`/admin/leads/${code}/follow-ups/${followUpId}`, { method: 'DELETE' })

export const completeFollowUp = (code, followUpId, body = {}) =>
  apiRequest(`/admin/leads/${code}/follow-ups/${followUpId}/complete`, {
    method: 'POST',
    body,
  })

export const rescheduleFollowUp = (code, followUpId, body) =>
  apiRequest(`/admin/leads/${code}/follow-ups/${followUpId}/reschedule`, {
    method: 'POST',
    body,
  })

// Quotations
export const listQuotations = (code, params = {}) =>
  apiRequest(`/admin/leads/${code}/quotations${toQuery(params)}`)

export const getQuotation = (code, quotationId) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}`)

export const createQuotation = (code, body) =>
  apiRequest(`/admin/leads/${code}/quotations`, { method: 'POST', body })

export const updateQuotationDraft = (code, quotationId, body) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}`, { method: 'PATCH', body })

export const deleteQuotationDraft = (code, quotationId) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}`, { method: 'DELETE' })

export const duplicateQuotation = (code, quotationId) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}/duplicate`, { method: 'POST' })

export const generateQuotationPdf = (code, quotationId, params = {}) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}/pdf${toQuery(params)}`, {
    method: 'POST',
  })

export function downloadQuotationPdfUrl(code, quotationId) {
  return `${API_URL}/admin/leads/${code}/quotations/${quotationId}/pdf`
}

export async function downloadQuotationPdf(code, quotationId, filename = 'quotation.pdf') {
  let res
  try {
    res = await authFetch(downloadQuotationPdfUrl(code, quotationId), {
      method: 'GET',
      headers: {
        Accept: 'application/pdf,application/json',
      },
    })
  } catch (err) {
    if (err?.code === 'SESSION_EXPIRED') throw err
    throw new Error('Could not reach server to download PDF. Is the backend running?')
  }

  const contentType = res.headers.get('Content-Type') || ''
  if (!res.ok) {
    const json = contentType.includes('json') ? await res.json().catch(() => ({})) : {}
    const err = new Error(json.message || `PDF download failed (${res.status})`)
    err.status = res.status
    throw err
  }

  // Never follow opaque cross-origin redirects as blob — server now streams the file
  if (contentType.includes('json')) {
    const json = await res.json().catch(() => ({}))
    const remote = json?.data?.url
    if (remote && String(remote).startsWith('http')) {
      window.open(remote, '_blank', 'noopener,noreferrer')
      return
    }
    throw new Error(json.message || 'PDF was generated but no downloadable file was returned')
  }

  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const name = match?.[1] || filename
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export const sendQuotation = (code, quotationId, body) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}/send`, { method: 'POST', body })

export const acceptQuotation = (code, quotationId, body = {}) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}/accept`, { method: 'POST', body })

export const rejectQuotation = (code, quotationId, body = {}) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}/reject`, { method: 'POST', body })

export const listQuotationCommunications = (code, quotationId) =>
  apiRequest(`/admin/leads/${code}/quotations/${quotationId}/communications`)

// Booking workflow
export const approveCustomer = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/approve-customer`, { method: 'POST', body })

export const saveFinalTrip = (code, body) =>
  apiRequest(`/admin/leads/${code}/final-trip`, { method: 'POST', body })

export function buildLeadDocumentFormData({ file, documentName }) {
  const fd = new FormData()
  if (file) fd.append('document', file)
  if (documentName != null) fd.append('documentName', documentName)
  return fd
}

export function buildPaymentRecordFormData(payload = {}) {
  const fd = new FormData()
  const {
    amount,
    paidTo,
    paymentMethod,
    transactionReference,
    paymentDate,
    notes,
    proof,
    driverId,
    driverCode,
    paymentType,
    allowAnySide,
  } = payload
  if (amount != null) fd.append('amount', String(amount))
  if (paidTo != null) fd.append('paidTo', paidTo)
  if (paymentMethod != null) fd.append('paymentMethod', paymentMethod)
  if (transactionReference != null) fd.append('transactionReference', transactionReference)
  if (paymentDate != null) fd.append('paymentDate', paymentDate)
  if (notes != null) fd.append('notes', notes)
  if (driverId) fd.append('driverId', driverId)
  if (driverCode) fd.append('driverCode', driverCode)
  if (paymentType) fd.append('paymentType', paymentType)
  if (allowAnySide) fd.append('allowAnySide', 'true')
  if (proof?.file) fd.append('proof', proof.file)
  return fd
}

export const uploadLeadDocument = (code, bodyOrFormData) =>
  apiRequest(`/admin/leads/${code}/documents`, { method: 'POST', body: bodyOrFormData })

export const configurePayment = (code, body) =>
  apiRequest(`/admin/leads/${code}/payment-config`, { method: 'POST', body })

export const recordPayment = (code, bodyOrFormData) =>
  apiRequest(`/admin/leads/${code}/payments`, { method: 'POST', body: bodyOrFormData })

export const updatePayment = (code, paymentId, body = {}) =>
  apiRequest(`/admin/leads/${code}/payments/${paymentId}`, { method: 'PATCH', body })

export const getPaymentSummary = (code) =>
  apiRequest(`/admin/leads/${code}/payments/summary`)

export const confirmBooking = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/confirm-booking`, { method: 'POST', body })

export const assignFleet = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/assign-fleet`, { method: 'POST', body })

export const updateFleetDriverFare = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/fleet-fare`, { method: 'PATCH', body })

export const startTrip = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/start-trip`, { method: 'POST', body })

export const completeTrip = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/complete-trip`, { method: 'POST', body })

export const getLeadBooking = (code) =>
  apiRequest(`/admin/leads/${code}/booking`)

export const listInvoices = (code) =>
  apiRequest(`/admin/leads/${code}/invoices`)

export const createInvoice = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/invoices`, { method: 'POST', body })

export const getInvoice = (code, invoiceId) =>
  apiRequest(`/admin/leads/${code}/invoices/${invoiceId}`)

export const updateInvoice = (code, invoiceId, body) =>
  apiRequest(`/admin/leads/${code}/invoices/${invoiceId}`, { method: 'PATCH', body })

export const deleteInvoice = (code, invoiceId) =>
  apiRequest(`/admin/leads/${code}/invoices/${invoiceId}`, { method: 'DELETE' })

export const sendInvoice = (code, invoiceId, body) =>
  apiRequest(`/admin/leads/${code}/invoices/${invoiceId}/send`, { method: 'POST', body })

export function invoicePdfUrl(code, invoiceId) {
  return `${API_URL}/admin/leads/${code}/invoices/${invoiceId}/pdf`
}

/** Open / download Trueway-style invoice PDF */
export async function downloadInvoicePdf(code, invoiceId, filename = 'invoice.pdf', { open = true } = {}) {
  let res
  try {
    res = await authFetch(invoicePdfUrl(code, invoiceId), {
      method: 'GET',
      headers: {
        Accept: 'application/pdf,application/json',
      },
    })
  } catch (err) {
    if (err?.code === 'SESSION_EXPIRED') throw err
    throw new Error('Could not reach server to open invoice PDF. Is the backend running?')
  }

  const contentType = res.headers.get('Content-Type') || ''
  if (!res.ok) {
    const json = contentType.includes('json') ? await res.json().catch(() => ({})) : {}
    const err = new Error(json.message || `Invoice PDF failed (${res.status})`)
    err.status = res.status
    throw err
  }

  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const name = match?.[1] || filename
  const url = URL.createObjectURL(blob)
  if (open) {
    window.open(url, '_blank', 'noopener,noreferrer')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    return
  }
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export const getRazorpayStatus = (code) =>
  apiRequest(`/admin/leads/${code}/razorpay/status`)

export const createRazorpayOrder = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/razorpay/order`, { method: 'POST', body })

export const verifyRazorpayPayment = (code, body) =>
  apiRequest(`/admin/leads/${code}/razorpay/verify`, { method: 'POST', body })

export const sendPaymentQr = (code, body = {}) =>
  apiRequest(`/admin/leads/${code}/payment-qr/send`, { method: 'POST', body })

export const getPaymentQrStatus = (code) =>
  apiRequest(`/admin/leads/${code}/payment-qr/status`)

function loadRazorpayScript() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) {
      resolve(window.Razorpay)
      return
    }
    const existing = document.querySelector('script[data-razorpay]')
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Razorpay))
      existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay')))
      return
    }
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.async = true
    script.dataset.razorpay = '1'
    script.onload = () => resolve(window.Razorpay)
    script.onerror = () => reject(new Error('Failed to load Razorpay checkout'))
    document.body.appendChild(script)
  })
}

/**
 * Create order → open Razorpay Checkout → verify + record payment.
 */
export async function payWithRazorpay(
  code,
  { amount, paidTo = 'COMPANY', paymentConfig, paymentTotalAmount } = {}
) {
  const orderJson = await createRazorpayOrder(code, {
    amount,
    paidTo,
    paymentConfig,
    paymentTotalAmount,
  })
  const order = orderJson.data
  if (!order?.orderId || !order?.keyId) {
    throw new Error(orderJson.message || 'Could not create Razorpay order')
  }

  const RazorpayCtor = await loadRazorpayScript()

  return new Promise((resolve, reject) => {
    const rzp = new RazorpayCtor({
      key: order.keyId,
      amount: order.amountPaise,
      currency: order.currency || 'INR',
      name: order.name || 'Taxi CRM',
      description: order.description || 'Booking payment',
      order_id: order.orderId,
      prefill: order.prefill || {},
      theme: { color: '#5B4BDB' },
      handler: async (response) => {
        try {
          const verified = await verifyRazorpayPayment(code, {
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            paidTo: order.paidTo || paidTo,
          })
          resolve(verified)
        } catch (err) {
          reject(err)
        }
      },
      modal: {
        ondismiss: () => reject(new Error('Razorpay checkout closed')),
      },
    })
    rzp.on('payment.failed', (resp) => {
      reject(
        new Error(
          resp?.error?.description ||
            resp?.error?.reason ||
            'Razorpay payment failed'
        )
      )
    })
    rzp.open()
  })
}