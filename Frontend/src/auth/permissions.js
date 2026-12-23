/**
 * Permission helpers — mirror backend Option C model.
 * Super admin bypasses all checks.
 */

export function normalizePermissions(list) {
  if (!Array.isArray(list)) return []
  return [...new Set(list.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean))]
}

export function hasPermission(user, required) {
  if (!user) return false
  if (user.isSuperAdmin) return true
  const needed = Array.isArray(required) ? required.filter(Boolean) : [required].filter(Boolean)
  if (!needed.length) return true
  const owned = new Set(normalizePermissions(user.permissions))
  return needed.some((key) => owned.has(String(key).toLowerCase()))
}

export function hasAllPermissions(user, required) {
  if (!user) return false
  if (user.isSuperAdmin) return true
  const needed = Array.isArray(required) ? required.filter(Boolean) : [required].filter(Boolean)
  if (!needed.length) return true
  const owned = new Set(normalizePermissions(user.permissions))
  return needed.every((key) => owned.has(String(key).toLowerCase()))
}

/**
 * Nav / route access:
 * - always → any authenticated user
 * - superAdmin → always
 * - permissions → need ANY matching key
 * - allowAuth → authenticated fallback (optional)
 */
export function canAccessNavItem(user, item) {
  if (!user || !item) return false
  if (item.always === true) return true
  if (user.isSuperAdmin) return true
  if (item.superAdminOnly) return false

  if (item.permissions?.length) {
    if (hasPermission(user, item.permissions)) return true
    // If permissions listed and user lacks them, only allowAuth can still open
    return item.allowAuth === true
  }

  return item.allowAuth === true
}

function filterNavChildren(children, user) {
  return (children || [])
    .map((child) => {
      if (child.children?.length) {
        const nested = filterNavChildren(child.children, user)
        if (!nested.length) return null
        return { ...child, children: nested }
      }
      return canAccessNavItem(user, child) ? child : null
    })
    .filter(Boolean)
}

export function filterNavigation(navItems, user) {
  return navItems
    .map((item) => {
      if (item.children?.length) {
        const children = filterNavChildren(item.children, user)
        if (!children.length) return null
        // Parent visible if any child is visible
        return { ...item, children }
      }
      return canAccessNavItem(user, item) ? item : null
    })
    .filter(Boolean)
}
