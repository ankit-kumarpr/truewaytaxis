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

export const listTripTypes = (params = {}) =>
  apiRequest(`/admin/trip-types/list${toQuery(params)}`)

export const getTripType = (id) =>
  apiRequest(`/admin/trip-types/details/${id}`)

export const createTripType = (body) =>
  apiRequest('/admin/trip-types/create', { method: 'POST', body })

export const updateTripType = (id, body) =>
  apiRequest(`/admin/trip-types/update/${id}`, { method: 'PATCH', body })

export const changeTripTypeStatus = (id, status) =>
  apiRequest(`/admin/trip-types/status/${id}`, { method: 'PATCH', body: { status } })

export const deleteTripType = (id) =>
  apiRequest(`/admin/trip-types/${id}`, { method: 'DELETE' })
