import { API_URL, authFetch } from './client'

function toQuery(params = {}) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    q.set(key, String(value))
  })
  const s = q.toString()
  return s ? `?${s}` : ''
}

/**
 * Download Excel or PDF from an admin export endpoint (filter query applied).
 * @param {string} path e.g. /admin/drivers/export.xlsx
 * @param {Record<string, string|number>} params current list filters (no page/limit)
 * @param {string} fallbackName
 */
export async function downloadListExport(path, params = {}, fallbackName = 'export.bin') {
  const res = await authFetch(`${API_URL}${path}${toQuery(params)}`, {
    method: 'GET',
    headers: {
      Accept: '*/*',
    },
  })

  if (!res.ok) {
    const json = await res.json().catch(() => ({}))
    const err = new Error(json.message || `Export failed (${res.status})`)
    err.status = res.status
    throw err
  }

  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const filename = match?.[1] || fallbackName
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return filename
}
