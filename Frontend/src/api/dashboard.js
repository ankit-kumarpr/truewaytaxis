import { apiRequest } from './client'

export const getDashboard = (params = {}) => {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
  })
  const s = q.toString()
  return apiRequest(`/admin/dashboard${s ? `?${s}` : ''}`)
}
