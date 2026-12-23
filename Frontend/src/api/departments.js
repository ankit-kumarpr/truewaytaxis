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

export const listDepartments = (params = {}) =>
  apiRequest(`/admin/departments/list${toQuery(params)}`)

export const getDepartment = (id) =>
  apiRequest(`/admin/departments/details/${id}`)

export const createDepartment = (body) =>
  apiRequest('/admin/departments/create', { method: 'POST', body })

export const updateDepartment = (id, body) =>
  apiRequest(`/admin/departments/update/${id}`, { method: 'PATCH', body })

export const changeDepartmentStatus = (id, status) =>
  apiRequest(`/admin/departments/status/${id}`, { method: 'PATCH', body: { status } })

export const deleteDepartment = (id) =>
  apiRequest(`/admin/departments/${id}`, { method: 'DELETE' })
