import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from './AuthContext'
import {
  listNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification as apiDeleteNotification,
  deleteAllNotifications as apiDeleteAllNotifications,
} from '../api/notifications'

const NotificationContext = createContext(null)

export function NotificationProvider({ children }) {
  const { user, bootstrapping } = useAuth()
  const userId = user?._id || user?.id || null
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const fetchedOnce = useRef(false)

  const refresh = useCallback(async ({ silent = false } = {}) => {
    if (bootstrapping) return
    if (!userId) {
      setNotifications([])
      setUnreadCount(0)
      fetchedOnce.current = false
      return
    }
    if (!silent) setLoading(true)
    try {
      const [listJson, countJson] = await Promise.all([
        listNotifications({ limit: 50, page: 1 }),
        getUnreadCount(),
      ])
      const rows = Array.isArray(listJson.data) ? listJson.data : []
      setNotifications(rows)
      const count =
        countJson?.data?.unreadCount ??
        listJson?.unreadCount ??
        rows.filter((n) => !n.read).length
      setUnreadCount(Number(count) || 0)
      fetchedOnce.current = true
    } catch {
      // keep last known
    } finally {
      if (!silent) setLoading(false)
    }
  }, [userId, bootstrapping])

  // Load as soon as auth is ready — don't wait for interval
  useEffect(() => {
    if (bootstrapping) return undefined
    if (!userId) {
      setNotifications([])
      setUnreadCount(0)
      return undefined
    }
    refresh()
    const id = setInterval(() => refresh({ silent: true }), 2000)
    return () => clearInterval(id)
  }, [userId, bootstrapping, refresh])

  // Re-fetch when tab becomes visible (covers sleep / missed polls)
  useEffect(() => {
    const onFocus = () => {
      if (!bootstrapping && userId) refresh({ silent: true })
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') onFocus()
    })
    return () => window.removeEventListener('focus', onFocus)
  }, [bootstrapping, userId, refresh])

  const markRead = useCallback(async (id) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    )
    setUnreadCount((c) => Math.max(0, c - 1))
    try {
      await markNotificationRead(id)
    } catch {
      refresh({ silent: true })
    }
  }, [refresh])

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
    setUnreadCount(0)
    try {
      await markAllNotificationsRead()
    } catch {
      refresh({ silent: true })
    }
  }, [refresh])

  const remove = useCallback(async (id) => {
    setNotifications((prev) => {
      const target = prev.find((n) => n.id === id)
      if (target && !target.read) setUnreadCount((c) => Math.max(0, c - 1))
      return prev.filter((n) => n.id !== id)
    })
    try {
      await apiDeleteNotification(id)
    } catch {
      refresh({ silent: true })
    }
  }, [refresh])

  const removeAll = useCallback(async () => {
    setNotifications([])
    setUnreadCount(0)
    try {
      await apiDeleteAllNotifications()
    } catch {
      refresh({ silent: true })
    }
  }, [refresh])

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      loading,
      ready: fetchedOnce.current || !userId || bootstrapping,
      refresh,
      markRead,
      markAllRead,
      remove,
      removeAll,
    }),
    [
      notifications,
      unreadCount,
      loading,
      userId,
      bootstrapping,
      refresh,
      markRead,
      markAllRead,
      remove,
      removeAll,
    ]
  )

  return (
    <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>
  )
}

export function useNotifications() {
  const ctx = useContext(NotificationContext)
  return (
    ctx || {
      notifications: [],
      unreadCount: 0,
      loading: false,
      ready: true,
      refresh: async () => {},
      markRead: async () => {},
      markAllRead: async () => {},
      remove: async () => {},
      removeAll: async () => {},
    }
  )
}
