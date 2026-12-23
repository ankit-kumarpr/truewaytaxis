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

export const listCarCategories = (params = {}) =>
  apiRequest(`/admin/car-categories/list${toQuery(params)}`)

export const getCarCategory = (id) =>
  apiRequest(`/admin/car-categories/details/${id}`)

export const createCarCategory = (body) =>
  apiRequest('/admin/car-categories/create', { method: 'POST', body })

export const updateCarCategory = (id, body) =>
  apiRequest(`/admin/car-categories/update/${id}`, { method: 'PATCH', body })

export const changeCarCategoryStatus = (id, status) =>
  apiRequest(`/admin/car-categories/status/${id}`, { method: 'PATCH', body: { status } })

export const deleteCarCategory = (id) =>
  apiRequest(`/admin/car-categories/${id}`, { method: 'DELETE' })
