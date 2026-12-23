const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4500/api/v1'

const ACCESS_KEY = 'trueway_access_token'
const REFRESH_KEY = 'trueway_refresh_token'

let refreshPromise = null
let memoryAccess = null
let memoryRefresh = null

function readStorage(key) {
  try {
    return sessionStorage.getItem(key) || null
  } catch {
    return null
  }
}

function writeStorage(key, value) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    /* private mode */
  }
}

export function getAccessToken() {
  return memoryAccess || readStorage(ACCESS_KEY)
}

export function getRefreshToken() {
  return memoryRefresh || readStorage(REFRESH_KEY)
}

export function setAccessToken(token) {
  memoryAccess = token || null
  writeStorage(ACCESS_KEY, memoryAccess)
}

export function setRefreshToken(token) {
  memoryRefresh = token || null
  writeStorage(REFRESH_KEY, memoryRefresh)
}

export function setTokens({ accessToken, refreshToken } = {}) {
  if (accessToken !== undefined) setAccessToken(accessToken)
  if (refreshToken !== undefined) setRefreshToken(refreshToken)
}

export function clearAccessToken() {
  memoryAccess = null
  memoryRefresh = null
  writeStorage(ACCESS_KEY, null)
  writeStorage(REFRESH_KEY, null)
}

/** @deprecated kept for AuthContext call sites */
export function markSessionLive() {}

export function hasSessionMarker() {
  return Boolean(getAccessToken() || getRefreshToken())
}

export function scrubLegacyAuthStorage() {
  try {
    localStorage.removeItem(ACCESS_KEY)
    localStorage.removeItem('trueway_auth_user')
  } catch {
    /* ignore */
  }
}

async function refreshAccessToken() {
  if (refreshPromise) return refreshPromise

  refreshPromise = (async () => {
    const refreshToken = getRefreshToken()
    if (!refreshToken) {
      clearAccessToken()
      const err = new Error('Session expired')
      err.status = 401
      err.code = 'SESSION_EXPIRED'
      throw err
    }

    const res = await fetch(`${API_URL}/auth/refresh-token`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refreshToken }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || !json.success) {
      clearAccessToken()
      const err = new Error(json.message || 'Session expired')
      err.status = res.status
      err.code = json.code || 'SESSION_EXPIRED'
      throw err
    }

    const nextAccess = json.data?.accessToken
    const nextRefresh = json.data?.refreshToken
    if (!nextAccess) {
      clearAccessToken()
      throw Object.assign(new Error('Session expired'), {
        status: 401,
        code: 'SESSION_EXPIRED',
      })
    }
    setTokens({ accessToken: nextAccess, refreshToken: nextRefresh || refreshToken })
    return true
  })()

  try {
    return await refreshPromise
  } finally {
    refreshPromise = null
  }
}

/** Page reload: restore tokens from sessionStorage, refresh if needed */
export async function bootstrapAccessToken() {
  scrubLegacyAuthStorage()
  memoryAccess = readStorage(ACCESS_KEY)
  memoryRefresh = readStorage(REFRESH_KEY)
  if (!memoryAccess && !memoryRefresh) return null
  if (memoryAccess) return true
  try {
    await refreshAccessToken()
    return true
  } catch {
    clearAccessToken()
    return null
  }
}

function authHeaders(extra = {}) {
  const headers = { Accept: 'application/json', ...extra }
  const token = getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

/**
 * Authenticated fetch with Bearer token + one refresh retry.
 */
export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    auth = true,
    headers: customHeaders = {},
    retry = true,
    signal,
  } = options

  const headers = authHeaders(customHeaders)

  let payload = body
  if (body != null && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: payload,
    signal,
  })

  if (res.status === 401 && auth && retry) {
    const code = await peekErrorCode(res)
    const shouldRefresh =
      code === 'TOKEN_EXPIRED' ||
      code === 'TOKEN_INVALID' ||
      code === 'SESSION_REVOKED' ||
      code == null ||
      code === 'SESSION_EXPIRED'
    if (shouldRefresh) {
      try {
        await refreshAccessToken()
        return apiRequest(path, { ...options, retry: false })
      } catch {
        try {
          window.dispatchEvent(new CustomEvent('auth:session-expired'))
        } catch {
          /* ignore */
        }
        throwObject({
          message: 'Session expired. Please login again.',
          status: 401,
          code: 'SESSION_EXPIRED',
        })
      }
    }
  }

  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.success === false) {
    throwObject({
      message: json.message || `Request failed (${res.status})`,
      status: res.status,
      code: json.code,
      data: json,
    })
  }

  return json
}

/** Binary download (PDF/XLSX) with Bearer + refresh */
export async function authFetch(url, options = {}) {
  const { retry = true, headers: customHeaders = {}, ...rest } = options
  const res = await fetch(url, {
    ...rest,
    headers: authHeaders(customHeaders),
  })

  if (res.status === 401 && retry) {
    try {
      await refreshAccessToken()
      return authFetch(url, { ...options, retry: false })
    } catch {
      try {
        window.dispatchEvent(new CustomEvent('auth:session-expired'))
      } catch {
        /* ignore */
      }
      const err = new Error('Session expired. Please login again.')
      err.status = 401
      err.code = 'SESSION_EXPIRED'
      throw err
    }
  }

  return res
}

async function peekErrorCode(res) {
  try {
    const clone = res.clone()
    const json = await clone.json()
    return json?.code
  } catch {
    return null
  }
}

function throwObject({ message, status, code, data }) {
  const err = new Error(message)
  err.status = status
  err.code = code
  err.data = data
  throw err
}

export { API_URL }
