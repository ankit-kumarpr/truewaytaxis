import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Bell, Menu, ChevronDown, User, Settings, LogOut, CheckCheck } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useNotifications } from '../../context/NotificationContext'
import Avatar from '../ui/Avatar'

function timeAgo(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return `${d}d ago`
}

export default function Header({ onMenuClick, collapsed }) {
  const { notifications, unreadCount, markRead, markAllRead } = useNotifications()
  const { user, logout, isSuperAdmin } = useAuth()
  const [notifOpen, setNotifOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const notifRef = useRef(null)
  const profileRef = useRef(null)
  const navigate = useNavigate()

  const displayName = user?.name || 'User'
  const roleLabel = isSuperAdmin
    ? 'Super Admin'
    : user?.designation?.name || user?.department?.name || 'Staff'

  useEffect(() => {
    const handler = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false)
      if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        document.getElementById('global-search')?.focus()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

  const recentNotifs = [...notifications]
    .sort((a, b) => Number(!a.read) - Number(!b.read))
    .slice(0, 5)

  const handleSearch = (e) => {
    e.preventDefault()
    if (!search.trim()) return
    const q = search.toLowerCase()
    if (q.includes('employee') || q.includes('staff')) navigate('/employees')
    else if (q.includes('department')) navigate('/departments')
    else if (q.includes('designation')) navigate('/designations')
    else if (q.includes('lead') || q.includes('book')) navigate('/leads')
    else if (q.includes('customer') || q.includes('cust')) navigate('/customers')
    else if (q.includes('driver')) navigate('/drivers')
    else if (q.includes('trip')) navigate('/trip-types')
    else if (q.includes('invoice')) navigate('/invoices')
    else if (q.includes('payment') || q.includes('account')) navigate('/payments')
    else if (q.includes('vendor')) navigate('/vendors')
    else if (q.includes('vehicle')) navigate('/vehicles')
    else navigate('/leads')
    setSearch('')
  }

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await logout()
      navigate('/login', { replace: true })
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <header className="h-[60px] bg-white border-b border-border flex items-center gap-3 px-4 lg:px-6 shrink-0 sticky top-0 z-30">
      <button
        type="button"
        onClick={onMenuClick}
        className="btn btn-ghost btn-sm px-2"
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        <Menu size={18} />
      </button>

      <form onSubmit={handleSearch} className="flex-1 max-w-xl">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" />
          <input
            id="global-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search leads, customers, drivers… (Ctrl + K)"
            className="w-full h-9 pl-9 pr-3 text-[13px] bg-[#F5F5FC] border border-transparent rounded-lg outline-none focus:border-primary focus:bg-white transition-colors placeholder:text-[#A0A0B8]"
          />
        </div>
      </form>

      <div className="flex items-center gap-1 ml-auto">
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => { setNotifOpen((o) => !o); setProfileOpen(false) }}
            className="relative btn btn-ghost btn-sm px-2"
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span
                className="absolute -top-0.5 -right-0.5 z-10 min-w-[16px] h-[16px] px-0.5 rounded-full text-white text-[9px] font-bold flex items-center justify-center leading-none"
                style={{ backgroundColor: '#EF4444' }}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-full mt-2 w-[340px] max-w-[calc(100vw-2rem)] bg-white border border-border rounded-xl shadow-xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <h3 className="text-[13px] font-semibold text-text">Notifications</h3>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllRead()}
                    className="flex items-center gap-1 text-[11px] text-primary font-medium hover:underline"
                  >
                    <CheckCheck size={12} /> Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-[320px] overflow-y-auto">
                {recentNotifs.length === 0 ? (
                  <p className="px-4 py-6 text-[12px] text-text-secondary text-center">No notifications</p>
                ) : (
                  recentNotifs.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        markRead(n.id)
                        setNotifOpen(false)
                        navigate(n.link || '/notifications')
                      }}
                      className={`w-full text-left px-4 py-3 border-b border-border last:border-0 hover:bg-bg transition-colors ${
                        !n.read ? 'bg-primary-light/40' : ''
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 shrink-0" />}
                        <div className={!n.read ? '' : 'ml-3.5'}>
                          <p className="text-[12px] font-medium text-text">{n.title}</p>
                          <p className="text-[11px] text-text-secondary mt-0.5 line-clamp-2">{n.message}</p>
                          <p className="text-[10px] text-text-secondary mt-1">{timeAgo(n.createdAt)}</p>
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
              <button
                type="button"
                onClick={() => { setNotifOpen(false); navigate('/notifications') }}
                className="w-full text-center py-2.5 text-[12px] font-medium text-primary hover:bg-bg border-t border-border"
              >
                View all notifications
              </button>
            </div>
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => { setProfileOpen((o) => !o); setNotifOpen(false) }}
            className="flex items-center gap-2 pl-2 pr-1 py-1 rounded-lg hover:bg-bg transition-colors"
          >
            <Avatar name={displayName} size="sm" />
            <div className="hidden sm:block text-left max-w-[140px]">
              <p className="text-[12px] font-semibold text-text leading-tight truncate">{displayName}</p>
              <p className="text-[10px] text-text-secondary leading-tight truncate">{roleLabel}</p>
            </div>
            <ChevronDown size={14} className="text-text-secondary hidden sm:block" />
          </button>

          {profileOpen && (
            <div className="absolute right-0 top-full mt-2 w-[220px] bg-white border border-border rounded-xl shadow-xl py-1 overflow-hidden">
              <div className="px-3 py-2.5 border-b border-border">
                <p className="text-[12px] font-semibold text-text truncate">{displayName}</p>
                <p className="text-[10px] text-text-secondary truncate">{user?.email}</p>
                <p className="text-[10px] text-primary font-medium mt-0.5">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => { setProfileOpen(false); navigate('/profile') }}
                className="w-full flex items-center gap-2 px-3 py-2 text-[12px] text-text hover:bg-bg"
              >
                <User size={14} /> My profile
              </button>
              <button
                type="button"
                onClick={() => { setProfileOpen(false); navigate('/settings') }}
                className="w-full flex items-center gap-2 px-3 py-2 text-[12px] text-text hover:bg-bg"
              >
                <Settings size={14} /> Settings
              </button>
              <div className="border-t border-border my-1" />
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-[12px] text-danger hover:bg-danger-bg disabled:opacity-60"
              >
                <LogOut size={14} /> {loggingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
