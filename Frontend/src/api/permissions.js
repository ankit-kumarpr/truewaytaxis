import { apiRequest } from './client'

/** Grouped ACTIVE catalog for assignment UIs */
export const getPermissionCatalog = () =>
  apiRequest('/admin/permissions/catalog')

export const seedPermissions = () =>
  apiRequest('/admin/permissions/seed', { method: 'POST' })
