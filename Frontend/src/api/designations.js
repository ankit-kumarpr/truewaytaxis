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

export const listDesignations = (params = {}) =>
  apiRequest(`/admin/designations/list${toQuery(params)}`)

export const getDesignation = (id) =>
  apiRequest(`/admin/designations/details/${id}`)

export const listDesignationsByDepartment = (departmentId) =>
  apiRequest(`/admin/designations/list/department/${departmentId}`)

export const createDesignation = (body) =>
  apiRequest('/admin/designations/create', { method: 'POST', body })

export const updateDesignation = (id, body) =>
  apiRequest(`/admin/designations/update/${id}`, { method: 'PATCH', body })

export const changeDesignationStatus = (id, status) =>
  apiRequest(`/admin/designations/status/${id}`, { method: 'PATCH', body: { status } })

export const deleteDesignation = (id) =>
  apiRequest(`/admin/designations/${id}`, { method: 'DELETE' })

export const setDesignationPermissions = (id, permissions) =>
  apiRequest(`/admin/designations/${id}/permissions`, {
    method: 'PUT',
    body: { permissions },
  })
