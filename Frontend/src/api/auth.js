import {
  apiRequest,
  clearAccessToken,
  setTokens,
} from './client'

export async function loginApi(email, password) {
  const json = await apiRequest('/auth/login', {
    method: 'POST',
    auth: false,
    body: { email, password },
  })
  const user = json.data?.user
  const accessToken = json.data?.accessToken
  const refreshToken = json.data?.refreshToken
  if (!user || !accessToken) throw new Error('Unexpected login response')
  setTokens({ accessToken, refreshToken })
  return { user }
}

export async function logoutApi() {
  try {
    await apiRequest('/auth/logout', { method: 'POST' })
  } catch {
    // ignore — still clear local session
  } finally {
    clearAccessToken()
  }
}

export async function getMeApi() {
  const json = await apiRequest('/auth/me')
  return json.data
}

export async function updateProfileApi(payload) {
  const json = await apiRequest('/auth/profile', {
    method: 'PATCH',
    body: payload,
  })
  return json.data
}
