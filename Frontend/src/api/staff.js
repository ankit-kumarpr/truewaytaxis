import { apiRequest } from './client'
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

/**
 * Build multipart FormData for employee create/update (files → Cloudinary on server).
 */
export function buildStaffFormData({
  name,
  email,
  phone,
  password,
  department,
  designation,
  status,
  address,
  documents = [],
  removeDocumentIds = [],
  grant,
  deny,
}) {
  const fd = new FormData()

  if (name != null) fd.append('name', name)
  if (email != null) fd.append('email', email)
  if (phone != null) fd.append('phone', phone)
  if (password) fd.append('password', password)
  if (department) fd.append('department', department)
  if (designation) fd.append('designation', designation)
  if (status) fd.append('status', status)
  if (address) fd.append('address', JSON.stringify(address))
  if (grant) fd.append('grant', JSON.stringify(grant))
  if (deny) fd.append('deny', JSON.stringify(deny))
  if (removeDocumentIds?.length) {
    fd.append('removeDocumentIds', JSON.stringify(removeDocumentIds))
  }

  const names = []
  documents.forEach((doc) => {
    if (!doc?.file) return
    fd.append('documents', doc.file)
    names.push(String(doc.name || '').trim() || doc.file.name || 'Document')
  })
  if (names.length) {
    fd.append('documentNames', JSON.stringify(names))
  }

  return fd
}

export const listStaff = (params = {}) =>
  apiRequest(`/admin/staff${toQuery(params)}`)

export const getStaff = (id) => apiRequest(`/admin/staff/${id}`)

export const createStaff = (payload) => {
  const body = payload instanceof FormData ? payload : buildStaffFormData(payload)
  return apiRequest('/admin/staff', { method: 'POST', body })
}

export const updateStaff = (id, payload) => {
  const body = payload instanceof FormData ? payload : buildStaffFormData(payload)
  return apiRequest(`/admin/staff/${id}`, { method: 'PATCH', body })
}

export const deleteStaff = (id) =>
  apiRequest(`/admin/staff/${id}`, { method: 'DELETE' })

export const setStaffPermissions = (id, { grant = [], deny = [] } = {}) =>
  apiRequest(`/admin/staff/${id}/permissions`, {
    method: 'PUT',
    body: { grant, deny },
  })

export const exportStaffExcel = (params = {}) =>
  downloadListExport('/admin/staff/export.xlsx', params, 'employees.xlsx')

export const exportStaffPdf = (params = {}) =>
  downloadListExport('/admin/staff/export.pdf', params, 'employees.pdf')
