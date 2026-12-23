import { apiRequest } from './client'
import { buildVendorFormData } from './vendors'
import { downloadListExport } from './exportDownload'

function toQuery(params = {}) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    q.set(key, String(value))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export function buildDriverFormData(payload = {}) {
  const fd = new FormData()
  const {
    name,
    email,
    phone,
    address,
    licenseNumber,
    aadhaarNumber,
    vendor,
    status,
    aadhaarFile,
    drivingLicenceFile,
    otherDocuments = [],
    removeDocumentIds = [],
  } = payload

  if (name != null) fd.append('name', name)
  if (email != null) fd.append('email', email)
  if (phone != null) fd.append('phone', phone)
  if (licenseNumber != null) fd.append('licenseNumber', licenseNumber)
  if (aadhaarNumber != null) fd.append('aadhaarNumber', aadhaarNumber)
  // Always send so backend can assign or clear ("" = unassigned)
  if (vendor !== undefined) fd.append('vendor', vendor || '')
  if (status) fd.append('status', status)
  if (address) fd.append('address', JSON.stringify(address))
  if (removeDocumentIds?.length) {
    fd.append('removeDocumentIds', JSON.stringify(removeDocumentIds))
  }
  if (aadhaarFile) fd.append('aadhaar', aadhaarFile)
  if (drivingLicenceFile) fd.append('drivingLicence', drivingLicenceFile)

  const otherNames = []
  ;(otherDocuments || []).forEach((doc) => {
    if (!doc?.file) return
    fd.append('others', doc.file)
    otherNames.push(String(doc.name || '').trim() || doc.file.name || 'Document')
  })
  if (otherNames.length) {
    fd.append('otherDocumentNames', JSON.stringify(otherNames))
  }

  return fd
}

export const listDrivers = (params = {}) =>
  apiRequest(`/admin/drivers/list${toQuery(params)}`)

export const getDriver = (code) =>
  apiRequest(`/admin/drivers/details/${code}`)

export const createDriver = (payload) => {
  const body = payload instanceof FormData ? payload : buildDriverFormData(payload)
  return apiRequest('/admin/drivers/create', { method: 'POST', body })
}

export const updateDriver = (code, payload) => {
  const body = payload instanceof FormData ? payload : buildDriverFormData(payload)
  return apiRequest(`/admin/drivers/update/${code}`, { method: 'PATCH', body })
}

export const changeDriverStatus = (code, status) =>
  apiRequest(`/admin/drivers/status/${code}`, { method: 'PATCH', body: { status } })

export const changeDriverVerification = (code, verificationStatus) =>
  apiRequest(`/admin/drivers/verification/${code}`, {
    method: 'PATCH',
    body: { verificationStatus },
  })

export const deleteDriver = (code) =>
  apiRequest(`/admin/drivers/${code}`, { method: 'DELETE' })

/** Convert driver → vendor (FormData preferred — same docs as vendor create) */
export const convertDriverToVendor = (code, body) => {
  const payload = body instanceof FormData ? body : buildVendorFormData(body)
  return apiRequest(`/admin/drivers/${code}/convert`, { method: 'POST', body: payload })
}

export const exportDriversExcel = (params = {}) =>
  downloadListExport('/admin/drivers/export.xlsx', params, 'drivers.xlsx')

export const exportDriversPdf = (params = {}) =>
  downloadListExport('/admin/drivers/export.pdf', params, 'drivers.pdf')
