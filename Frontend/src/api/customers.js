import { apiRequest } from './client'
import { downloadListExport } from './exportDownload'

export const CUSTOMER_TYPES = [
  { value: 'UNVERIFIED', label: 'Normal' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'B2B', label: 'B2B' },
]

export const CUSTOMER_STATUSES = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
]

function toQuery(params = {}) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    q.set(key, String(value))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export function buildCustomerFormData(payload = {}) {
  const fd = new FormData()
  const {
    name,
    phone,
    email,
    altPhone,
    locality,
    city,
    state,
    pincode,
    address,
    customerType,
    status,
    notes,
    documents = [],
    removeDocumentIds = [],
  } = payload

  if (name != null) fd.append('name', name)
  if (phone != null) fd.append('phone', phone)
  if (email != null) fd.append('email', email)
  if (altPhone != null) fd.append('altPhone', altPhone)
  if (locality != null) fd.append('locality', locality)
  if (city != null) fd.append('city', city)
  if (state != null) fd.append('state', state)
  if (pincode != null) fd.append('pincode', pincode)
  if (address != null) fd.append('address', address)
  if (customerType != null) fd.append('customerType', customerType)
  if (status != null) fd.append('status', status)
  if (notes != null) fd.append('notes', notes)

  if (removeDocumentIds?.length) {
    fd.append('removeDocumentIds', JSON.stringify(removeDocumentIds))
  }

  const names = []
  ;(documents || []).forEach((doc) => {
    if (!doc?.file) return
    fd.append('documents', doc.file)
    names.push(String(doc.name || '').trim() || doc.file.name || 'Document')
  })
  if (names.length) {
    fd.append('documentNames', JSON.stringify(names))
  }

  return fd
}

export const listCustomers = (params = {}) =>
  apiRequest(`/admin/customers/list${toQuery(params)}`)

export const getCustomer = (code) =>
  apiRequest(`/admin/customers/details/${code}`)

export const createCustomer = (bodyOrFormData) =>
  apiRequest('/admin/customers/create', { method: 'POST', body: bodyOrFormData })

export const updateCustomer = (code, bodyOrFormData) =>
  apiRequest(`/admin/customers/update/${code}`, { method: 'PATCH', body: bodyOrFormData })

export const changeCustomerStatus = (code, status) =>
  apiRequest(`/admin/customers/status/${code}`, { method: 'PATCH', body: { status } })

export const deleteCustomer = (code) =>
  apiRequest(`/admin/customers/${code}`, { method: 'DELETE' })

export const convertLeadToCustomer = (leadCode, body = {}) =>
  apiRequest(`/admin/leads/${leadCode}/convert`, { method: 'POST', body })

export const exportCustomersExcel = (params = {}) =>
  downloadListExport('/admin/customers/export.xlsx', params, 'customers.xlsx')

export const exportCustomersPdf = (params = {}) =>
  downloadListExport('/admin/customers/export.pdf', params, 'customers.pdf')
