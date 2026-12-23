import { apiRequest } from './client'
import { downloadListExport } from './exportDownload'

function toQuery(params = {}) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    q.set(key, String(value))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

export function buildVehicleFormData(payload = {}) {
  const fd = new FormData()
  const {
    vehicleNumber,
    category,
    vendor,
    driver,
    status,
    rcData,
    rcDisplayRows,
    rcFetchedAt,
    refetchRc,
    images = [],
    removeImageIds = [],
  } = payload

  if (vehicleNumber != null) fd.append('vehicleNumber', vehicleNumber)
  if (category != null) fd.append('category', category)
  // Always send so backend can assign or clear ("" = unassigned)
  if (vendor !== undefined) fd.append('vendor', vendor || '')
  if (driver !== undefined) fd.append('driver', driver || '')
  if (status) fd.append('status', status)
  if (rcData && typeof rcData === 'object') {
    fd.append('rcData', JSON.stringify(rcData))
  }
  if (Array.isArray(rcDisplayRows)) {
    fd.append('rcDisplayRows', JSON.stringify(rcDisplayRows))
  }
  if (rcFetchedAt) fd.append('rcFetchedAt', rcFetchedAt)
  if (refetchRc) fd.append('refetchRc', '1')
  if (removeImageIds?.length) {
    fd.append('removeImageIds', JSON.stringify(removeImageIds))
  }
  ;(images || []).forEach((file) => {
    if (file) fd.append('images', file)
  })

  return fd
}

export const lookupVehicleRc = (vehicleNumber) =>
  apiRequest('/admin/vehicles/lookup-rc', {
    method: 'POST',
    body: { vehicleNumber },
  })

export const listVehicles = (params = {}) =>
  apiRequest(`/admin/vehicles/list${toQuery(params)}`)

export const getVehicle = (code) =>
  apiRequest(`/admin/vehicles/details/${code}`)

export const createVehicle = (payload) => {
  const body = payload instanceof FormData ? payload : buildVehicleFormData(payload)
  return apiRequest('/admin/vehicles/create', { method: 'POST', body })
}

export const updateVehicle = (code, payload) => {
  const body = payload instanceof FormData ? payload : buildVehicleFormData(payload)
  return apiRequest(`/admin/vehicles/update/${code}`, { method: 'PATCH', body })
}

export const changeVehicleStatus = (code, status) =>
  apiRequest(`/admin/vehicles/status/${code}`, { method: 'PATCH', body: { status } })

export const deleteVehicle = (code) =>
  apiRequest(`/admin/vehicles/${code}`, { method: 'DELETE' })

export const exportVehiclesExcel = (params = {}) =>
  downloadListExport('/admin/vehicles/export.xlsx', params, 'vehicles.xlsx')

export const exportVehiclesPdf = (params = {}) =>
  downloadListExport('/admin/vehicles/export.pdf', params, 'vehicles.pdf')
