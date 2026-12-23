import { NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, X, Sparkles, Car } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useNotifications } from '../../context/NotificationContext'
import { NAVIGATION } from '../../config/navigation'
import { filterNavigation } from '../../auth/permissions'

export default function Sidebar({ open, collapsed, onClose }) {
  const { unreadCount } = useNotifications()
  const { user } = useAuth()
  const location = useLocation()
  const navItems = useMemo(() => filterNavigation(NAVIGATION, user), [user])

  const pathMatches = (to, pathname) =>
    Boolean(to) && (pathname === to || pathname.startsWith(`${to}/`))

  const itemIsActive = (item, pathname) => {
    if (item?.to && pathMatches(item.to, pathname)) return true
    return Boolean(item?.children?.some((c) => itemIsActive(c, pathname)))
  }

  const firstLeaf = (item) => {
    if (item?.to) return item
    for (const child of item?.children || []) {
      const leaf = firstLeaf(child)
      if (leaf) return leaf
    }
    return null
  }

  const [openGroups, setOpenGroups] = useState(() => {
    const initial = {}
    NAVIGATION.forEach((item) => {
      if (item.children?.some((c) => itemIsActive(c, location.pathname))) {
        initial[item.label] = true
      }
      item.children?.forEach((child) => {
        if (child.children?.some((c) => itemIsActive(c, location.pathname))) {
          initial[`${item.label}:${child.label}`] = true
        }
      })
    })
    return initial
  })

  const toggleGroup = (label) => {
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }))
  }

  const linkClass = ({ isActive }) =>
    `flex items-center gap-2.5 px-3 py-[8px] rounded-lg text-[13px] font-medium transition-colors relative ${
      collapsed ? 'justify-center px-0' : ''
    } ${
      isActive
        ? 'bg-primary text-white'
        : 'text-[#A0A3C0] hover:bg-sidebar-hover hover:text-white'
    }`

  const renderNav = (isMobile = false) => (
    <div className="flex flex-col h-full">
      <div className={`flex items-center h-[60px] shrink-0 ${collapsed && !isMobile ? 'justify-center px-2' : 'gap-2.5 px-4'}`}>
        <img
          src="/logo.avif"
          alt="Trueway Taxis"
          className="w-8 h-8 rounded-lg object-contain shrink-0 bg-white/5"
        />
        {(!collapsed || isMobile) && (
          <span className="text-[15px] font-semibold text-white tracking-tight">Trueway Taxis</span>
        )}
        {isMobile && (
          <button type="button" onClick={onClose} className="ml-auto text-[#A0A3C0] hover:text-white">
            <X size={18} />
          </button>
        )}
      </div>

      <nav className={`flex-1 overflow-y-auto py-2 space-y-0.5 ${collapsed && !isMobile ? 'px-2' : 'px-3'}`}>
        {navItems.map((item) => {
          if (item.children) {
            const isChildActive = item.children.some((c) => itemIsActive(c, location.pathname))
            const isOpen = openGroups[item.label] ?? isChildActive

            if (collapsed && !isMobile) {
              const first = firstLeaf(item)
              if (!first?.to) return null
              return (
                <NavLink
                  key={item.label}
                  to={first.to}
                  title={item.label}
                  className={linkClass}
                >
                  <item.icon size={16} strokeWidth={1.75} />
                </NavLink>
              )
            }

            return (
              <div key={item.label}>
                <button
                  type="button"
                  onClick={() => toggleGroup(item.label)}
                  className={`w-full flex items-center gap-2.5 px-3 py-[8px] rounded-lg text-[13px] font-medium transition-colors ${
                    isChildActive
                      ? 'bg-primary text-white'
                      : 'text-[#A0A3C0] hover:bg-sidebar-hover hover:text-white'
                  }`}
                >
                  <item.icon size={16} strokeWidth={1.75} />
                  <span className="flex-1 text-left">{item.label}</span>
                  <ChevronDown size={14} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && (
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-[#2A2B4A] pl-3">
                    {item.children.map((child) => {
                      if (child.children?.length) {
                        const nestKey = `${item.label}:${child.label}`
                        const nestActive = child.children.some((c) =>
                          itemIsActive(c, location.pathname)
                        )
                        const nestOpen = openGroups[nestKey] ?? nestActive
                        return (
                          <div key={nestKey}>
                            <button
                              type="button"
                              onClick={() => toggleGroup(nestKey)}
                              className={`w-full flex items-center gap-2 px-3 py-[6px] rounded-lg text-[12px] font-medium transition-colors ${
                                nestActive
                                  ? 'text-white bg-sidebar-hover'
                                  : 'text-[#A0A3C0] hover:text-white'
                              }`}
                            >
                              <span className="flex-1 text-left">{child.label}</span>
                              <ChevronDown
                                size={13}
                                className={`transition-transform ${nestOpen ? 'rotate-180' : ''}`}
                              />
                            </button>
                            {nestOpen ? (
                              <div className="ml-3 mt-0.5 space-y-0.5 border-l border-[#2A2B4A] pl-2">
                                {child.children.map((grand) => (
                                  <NavLink
                                    key={grand.to}
                                    to={grand.to}
                                    end
                                    onClick={onClose}
                                    className={({ isActive }) =>
                                      `block px-3 py-[6px] rounded-lg text-[12px] font-medium transition-colors ${
                                        isActive
                                          ? 'text-white bg-sidebar-hover'
                                          : 'text-[#A0A3C0] hover:text-white'
                                      }`
                                    }
                                  >
                                    {grand.label}
                                  </NavLink>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        )
                      }
                      return (
                        <NavLink
                          key={child.to}
                          to={child.to}
                          end
                          onClick={onClose}
                          className={({ isActive }) =>
                            `block px-3 py-[6px] rounded-lg text-[12px] font-medium transition-colors ${
                              isActive ? 'text-white bg-sidebar-hover' : 'text-[#A0A3C0] hover:text-white'
                            }`
                          }
                        >
                          {child.label}
                        </NavLink>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          }

          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={onClose}
              title={collapsed && !isMobile ? item.label : undefined}
              className={(props) => `${linkClass(props)}`}
            >
              <item.icon size={16} strokeWidth={1.75} />
              {(!collapsed || isMobile) && <span className="flex-1">{item.label}</span>}
              {(!collapsed || isMobile) && item.badge && unreadCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-semibold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
              {collapsed && !isMobile && item.badge && unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-danger" />
              )}
            </NavLink>
          )
        })}
      </nav>

      {(!collapsed || isMobile) && user?.isSuperAdmin && (
        <div className="px-3 pb-4 shrink-0">
          <div className="rounded-xl bg-gradient-to-br from-primary to-[#8B5CF6] p-4 relative overflow-hidden">
            <div className="relative z-10">
              <div className="flex items-center gap-1.5 mb-1">
                <Sparkles size={14} className="text-white/90" />
                <span className="text-[12px] font-semibold text-white">Super Admin</span>
              </div>
              <p className="text-[11px] text-white/75 leading-relaxed">
                Full access to organization & CRM modules.
              </p>
            </div>
            <Car size={64} className="absolute -right-2 -bottom-2 text-white/15 rotate-[-15deg]" />
          </div>
        </div>
      )}
    </div>
  )

  return (
    <>
      <aside
        className={`hidden lg:flex flex-col bg-sidebar shrink-0 h-screen sticky top-0 transition-all duration-200 ease-in-out ${
          collapsed ? 'w-[72px]' : 'w-[240px]'
        }`}
      >
        {renderNav(false)}
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={onClose} />
          <aside className="absolute left-0 top-0 bottom-0 w-[260px] bg-sidebar shadow-xl">
            {renderNav(true)}
          </aside>
        </div>
      )}
    </>
  )
}
