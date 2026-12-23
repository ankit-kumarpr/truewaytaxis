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

const SINGLE_DOC_KEYS = [
  'cancelledCheque',
  'aadhaar',
  'pan',
  'companyRegistration',
  'gstCertificate',
]

/**
 * Multipart FormData for vendor create/update (docs → Cloudinary on server).
 */
export function buildVendorFormData(payload = {}) {
  const fd = new FormData()
  const {
    name,
    vendorType,
    contactPerson,
    ownerName,
    phone,
    alternatePhone,
    gstNumber,
    companyRegistrationNo,
    panNumber,
    aadhaarNumber,
    address,
    emergencyContact,
    bank,
    email,
    username,
    password,
    status,
    useGlobalShare,
    sharePercent,
    files = {},
    otherFiles = [],
    removeDocumentIds = [],
  } = payload

  if (name != null) fd.append('name', name)
  if (vendorType != null) fd.append('vendorType', vendorType)
  // TODO: re-enable when Contact Person / Owner Name fields are shown again
  // if (contactPerson != null) fd.append('contactPerson', contactPerson)
  // if (ownerName != null) fd.append('ownerName', ownerName)
  if (phone != null) fd.append('phone', phone)
  if (alternatePhone != null) fd.append('alternatePhone', alternatePhone)
  if (gstNumber != null) fd.append('gstNumber', gstNumber)
  if (companyRegistrationNo != null) fd.append('companyRegistrationNo', companyRegistrationNo)
  if (panNumber != null) fd.append('panNumber', panNumber)
  if (aadhaarNumber != null) fd.append('aadhaarNumber', aadhaarNumber)
  if (address) fd.append('address', JSON.stringify(address))
  if (emergencyContact) fd.append('emergencyContact', JSON.stringify(emergencyContact))
  if (bank) fd.append('bank', JSON.stringify(bank))
  // Login fields optional — send even when empty so backend can clear/skip
  if (email != null) fd.append('email', String(email).trim())
  if (username != null) fd.append('username', String(username).trim().toLowerCase())
  if (password) fd.append('password', password)
  if (status) fd.append('status', status)
  if (useGlobalShare != null) fd.append('useGlobalShare', useGlobalShare ? 'true' : 'false')
  if (!useGlobalShare && sharePercent != null && sharePercent !== '') {
    fd.append('sharePercent', String(sharePercent))
  } else if (useGlobalShare) {
    fd.append('sharePercent', '')
  }
  if (removeDocumentIds?.length) {
    fd.append('removeDocumentIds', JSON.stringify(removeDocumentIds))
  }

  SINGLE_DOC_KEYS.forEach((key) => {
    if (files[key]) fd.append(key, files[key])
  })
  ;(otherFiles || []).forEach((file) => {
    if (file) fd.append('others', file)
  })

  return fd
}

export const listVendors = (params = {}) =>
  apiRequest(`/admin/vendors/list${toQuery(params)}`)

export const getVendor = (id) =>
  apiRequest(`/admin/vendors/details/${id}`)

export const createVendor = (payload) => {
  const body = payload instanceof FormData ? payload : buildVendorFormData(payload)
  return apiRequest('/admin/vendors/create', { method: 'POST', body })
}

export const updateVendor = (id, payload) => {
  const body = payload instanceof FormData ? payload : buildVendorFormData(payload)
  return apiRequest(`/admin/vendors/update/${id}`, { method: 'PATCH', body })
}

export const changeVendorStatus = (id, status) =>
  apiRequest(`/admin/vendors/status/${id}`, { method: 'PATCH', body: { status } })

export const deleteVendor = (id) =>
  apiRequest(`/admin/vendors/${id}`, { method: 'DELETE' })

/** Download Excel for current filters */
export async function exportVendorsExcel(params = {}) {
  const res = await authFetch(`${API_URL}/admin/vendors/export${toQuery(params)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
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
  const filename = match?.[1] || `vendors-${new Date().toISOString().slice(0, 10)}.xlsx`

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
