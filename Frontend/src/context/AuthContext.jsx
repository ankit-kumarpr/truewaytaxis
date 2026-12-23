import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { loginApi, logoutApi, getMeApi } from '../api/auth'
import {
  bootstrapAccessToken,
  clearAccessToken,
  scrubLegacyAuthStorage,
} from '../api/client'
import { hasPermission, hasAllPermissions } from '../auth/permissions'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [bootstrapping, setBootstrapping] = useState(true)
  const [authError, setAuthError] = useState(null)

  const applySession = useCallback((nextUser) => {
    setUser(nextUser || null)
  }, [])

  const clearSession = useCallback(() => {
    clearAccessToken()
    scrubLegacyAuthStorage()
    setUser(null)
  }, [])

  useEffect(() => {
    const onExpired = () => clearSession()
    window.addEventListener('auth:session-expired', onExpired)
    return () => window.removeEventListener('auth:session-expired', onExpired)
  }, [clearSession])

  // Rehydrate: sessionStorage tokens → /me
  useEffect(() => {
    let cancelled = false
    scrubLegacyAuthStorage()

    ;(async () => {
      try {
        const ok = await bootstrapAccessToken()
        if (!ok) {
          if (!cancelled) {
            setUser(null)
            setBootstrapping(false)
          }
          return
        }
        const me = await getMeApi()
        if (!cancelled) {
          applySession(me)
          setAuthError(null)
        }
      } catch {
        if (!cancelled) clearSession()
      } finally {
        if (!cancelled) setBootstrapping(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [applySession, clearSession])

  const login = useCallback(
    async (email, password) => {
      setAuthError(null)
      const { user: nextUser } = await loginApi(email, password)
      applySession(nextUser)
      return nextUser
    },
    [applySession]
  )

  const logout = useCallback(async () => {
    await logoutApi()
    clearSession()
  }, [clearSession])

  const refreshUser = useCallback(async () => {
    const me = await getMeApi()
    applySession(me)
    return me
  }, [applySession])

  const value = useMemo(
    () => ({
      user,
      bootstrapping,
      authError,
      isAuthenticated: Boolean(user),
      isSuperAdmin: Boolean(user?.isSuperAdmin),
      permissions: user?.permissions || [],
      login,
      logout,
      refreshUser,
      can: (keys) => hasPermission(user, keys),
      canAll: (keys) => hasAllPermissions(user, keys),
      setAuthError,
    }),
    [user, bootstrapping, authError, login, logout, refreshUser]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
