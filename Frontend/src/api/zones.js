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

export const listZones = (params = {}) =>
  apiRequest(`/admin/zones/list${toQuery(params)}`)

export const getZone = (id) => apiRequest(`/admin/zones/details/${id}`)

export const createZone = (body) =>
  apiRequest('/admin/zones/create', { method: 'POST', body })

export const updateZone = (id, body) =>
  apiRequest(`/admin/zones/update/${id}`, { method: 'PATCH', body })

/** Assign / replace employees on a zone (no polygon change). */
export const assignZoneEmployees = (id, assignedEmployees) =>
  apiRequest(`/admin/zones/update/${id}`, {
    method: 'PATCH',
    body: { assignedEmployees },
  })

export const changeZoneStatus = (id, status) =>
  apiRequest(`/admin/zones/status/${id}`, { method: 'PATCH', body: { status } })

/** Zones assigned to one employee */
export const listZonesForEmployee = (employeeId, params = {}) =>
  apiRequest(`/admin/zones/list${toQuery({ ...params, employeeId, limit: params.limit || 50 })}`)

export const deleteZone = (id) =>
  apiRequest(`/admin/zones/${id}`, { method: 'DELETE' })

export const geocodeSearch = (q) =>
  apiRequest(`/admin/zones/geocode${toQuery({ q })}`)
