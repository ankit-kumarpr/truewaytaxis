import { apiRequest } from './client'

export const getApiSettings = () => apiRequest('/admin/api-settings')

export const updateApiSettings = (body) =>
  apiRequest('/admin/api-settings', { method: 'PUT', body })
