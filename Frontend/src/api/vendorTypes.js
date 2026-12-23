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

export const listVendorTypes = (params = {}) =>
  apiRequest(`/admin/vendor-types/list${toQuery(params)}`)

export const getVendorType = (id) =>
  apiRequest(`/admin/vendor-types/details/${id}`)

export const createVendorType = (body) =>
  apiRequest('/admin/vendor-types/create', { method: 'POST', body })

export const updateVendorType = (id, body) =>
  apiRequest(`/admin/vendor-types/update/${id}`, { method: 'PATCH', body })

export const changeVendorTypeStatus = (id, status) =>
  apiRequest(`/admin/vendor-types/status/${id}`, { method: 'PATCH', body: { status } })

export const deleteVendorType = (id) =>
  apiRequest(`/admin/vendor-types/${id}`, { method: 'DELETE' })
