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

export const listFeedbackTypes = (params = {}) =>
  apiRequest(`/admin/feedback-types/list${toQuery(params)}`)

export const createFeedbackType = (body) =>
  apiRequest('/admin/feedback-types/create', { method: 'POST', body })

export const updateFeedbackType = (id, body) =>
  apiRequest(`/admin/feedback-types/update/${id}`, { method: 'PATCH', body })

export const changeFeedbackTypeStatus = (id, status) =>
  apiRequest(`/admin/feedback-types/status/${id}`, { method: 'PATCH', body: { status } })

export const deleteFeedbackType = (id) =>
  apiRequest(`/admin/feedback-types/${id}`, { method: 'DELETE' })

export const listFeedback = (params = {}) =>
  apiRequest(`/admin/feedback/list${toQuery(params)}`)

export const getFeedbackSummary = (params = {}) =>
  apiRequest(`/admin/feedback/summary${toQuery(params)}`)

export const lookupFeedbackLead = (leadId) =>
  apiRequest(`/admin/feedback/lead-lookup?leadId=${encodeURIComponent(leadId)}`)

export const createFeedback = (body) =>
  apiRequest('/admin/feedback/create', { method: 'POST', body })

export const updateLeadFeedback = (id, body) =>
  apiRequest(`/admin/feedback/update/${id}`, { method: 'PATCH', body })

export const deleteLeadFeedback = (id) =>
  apiRequest(`/admin/feedback/${id}`, { method: 'DELETE' })
