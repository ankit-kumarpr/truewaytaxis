import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { canAccessNavItem } from '../../auth/permissions'
import { getRouteAccess } from '../../config/navigation'

export default function RequirePermission({ permissions, allowAuth, children }) {
  const { user, isSuperAdmin } = useAuth()
  const location = useLocation()

  const access =
    permissions || allowAuth !== undefined
      ? { permissions, allowAuth }
      : getRouteAccess(location.pathname)

  const allowed = isSuperAdmin || canAccessNavItem(user, access)

  if (!allowed) {
    if (children !== undefined) return null
    // Profile is always allowed — avoids bounce loops when Dashboard is locked
    const fallback = location.pathname === '/profile' ? '/login' : '/profile'
    return <Navigate to={fallback} replace state={{ from: location }} />
  }

  return children !== undefined ? children : <Outlet />
}
