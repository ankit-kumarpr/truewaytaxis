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

export const PREF_LABELS = {
  leads: 'Leads (create → complete)',
  payments: 'Payments & amounts',
  drivers: 'Drivers',
  vehicles: 'Vehicles',
  vendors: 'Vendors',
  bookings: 'Bookings / trips',
}

export const listNotifications = (params = {}) =>
  apiRequest(`/admin/notifications${toQuery(params)}`)

export const getUnreadCount = () =>
  apiRequest('/admin/notifications/unread-count')

export const markNotificationRead = (id) =>
  apiRequest(`/admin/notifications/${id}/read`, { method: 'POST', body: {} })

export const markAllNotificationsRead = () =>
  apiRequest('/admin/notifications/read-all', { method: 'POST', body: {} })

export const deleteNotification = (id) =>
  apiRequest(`/admin/notifications/${id}`, { method: 'DELETE' })

export const deleteAllNotifications = () =>
  apiRequest('/admin/notifications', { method: 'DELETE' })

export const getNotificationPreferences = () =>
  apiRequest('/admin/notifications/preferences')

export const updateNotificationPreferences = (body) =>
  apiRequest('/admin/notifications/preferences', { method: 'PUT', body })
