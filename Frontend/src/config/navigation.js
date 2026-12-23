import {
  LayoutDashboard, CalendarDays, Users, UserCheck, Car,
  FileText, CreditCard, Settings, Building2, MessageSquare,
  Bell, Briefcase, BadgeCheck, Network, KeyRound,
  Store, Tags, Layers, ListTree, User, CheckCircle2, MapPinned,
} from 'lucide-react'

/**
 * Sidebar + route ACL source of truth.
 *
 * - always: visible to every logged-in user
 * - permissions: ANY key grants access (super admin always passes)
 */
export const NAVIGATION = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, permissions: ['dashboard.view'] },

  {
    label: 'Leads',
    icon: CalendarDays,
    permissions: ['leads.view'],
    children: [
      { to: '/leads', label: 'All Leads', icon: CalendarDays, permissions: ['leads.view'] },
      {
        to: '/leads/new',
        label: 'Create Lead',
        icon: CalendarDays,
        permissions: ['leads.create'],
      },
      {
        to: '/bookings/quotation-sent',
        label: 'Inquiry',
        icon: FileText,
        permissions: ['leads.view'],
      },
    ],
  },
  {
    label: 'Booking',
    icon: CalendarDays,
    permissions: ['leads.view'],
    children: [
      {
        to: '/bookings/unassigned',
        label: 'Unassigned',
        icon: CalendarDays,
        permissions: ['leads.view'],
      },
      {
        to: '/bookings/assigned',
        label: 'Assigned',
        icon: CalendarDays,
        permissions: ['leads.view'],
      },
      {
        to: '/bookings/completed',
        label: 'Completed',
        icon: CheckCircle2,
        permissions: ['leads.view'],
      },
    ],
  },
  { to: '/customers', label: 'Customers', icon: Users, permissions: ['customers.view'] },
  {
    label: 'Vendor',
    icon: Store,
    permissions: ['vendors.view', 'vendor_types.view'],
    children: [
      { to: '/vendors', label: 'All Vendors', icon: Store, permissions: ['vendors.view'] },
      { to: '/vendor-types', label: 'Vendor Types', icon: Tags, permissions: ['vendor_types.view'] },
    ],
  },
  {
    label: 'Cab',
    icon: Car,
    permissions: ['vehicles.view', 'car_categories.view'],
    children: [
      { to: '/vehicles', label: 'All Vehicles', icon: Car, permissions: ['vehicles.view'] },
      { to: '/car-categories', label: 'Car Categories', icon: Layers, permissions: ['car_categories.view'] },
    ],
  },
  { to: '/drivers', label: 'Driver', icon: UserCheck, permissions: ['drivers.view'] },
  {
    label: 'Feedback',
    icon: MessageSquare,
    permissions: ['leads.view', 'leads.feedback', 'feedback_types.view'],
    children: [
      {
        to: '/feedback',
        label: 'Complete Feedback',
        icon: MessageSquare,
        permissions: ['leads.view', 'leads.feedback'],
      },
      {
        to: '/feedback-types',
        label: 'Feedback Types',
        icon: MessageSquare,
        permissions: ['feedback_types.view'],
      },
    ],
  },
  {
    to: '/trip-types',
    label: 'Trip Types',
    icon: ListTree,
    permissions: ['trip_types.view'],
  },
  {
    to: '/zones',
    label: 'Zones',
    icon: MapPinned,
    permissions: ['zones.view'],
  },
  {
    label: 'Billing',
    icon: FileText,
    permissions: ['leads.quotations', 'invoices.view', 'leads.bookings_confirm', 'leads.payments'],
    children: [
      {
        to: '/quotations',
        label: 'Quotations',
        icon: FileText,
        permissions: ['leads.view', 'leads.quotations'],
      },
      {
        to: '/invoices',
        label: 'Invoices',
        icon: FileText,
        permissions: ['invoices.view', 'leads.bookings_confirm'],
      },
      {
        to: '/payments',
        label: 'Payments',
        icon: CreditCard,
        permissions: ['leads.payments', 'leads.view'],
      },
    ],
  },
  {
    label: 'Accounts',
    icon: CreditCard,
    permissions: ['accounts.view', 'leads.payments', 'leads.view'],
    children: [
      {
        to: '/accounts/payment-details',
        label: 'Payment details',
        icon: CreditCard,
        permissions: ['accounts.view', 'leads.payments', 'leads.view'],
      },
      {
        to: '/accounts/complete-report',
        label: 'Complete report',
        icon: CreditCard,
        permissions: ['accounts.view', 'leads.payments', 'leads.view'],
      },
      {
        to: '/accounts/add-payment',
        label: 'Add payment',
        icon: CreditCard,
        permissions: ['accounts.view', 'leads.payments'],
      },
      {
        to: '/accounts/driver-payments',
        label: 'Driver payments',
        icon: CreditCard,
        permissions: ['accounts.view', 'leads.payments', 'leads.view'],
      },
    ],
  },
  {
    label: 'Organization',
    icon: Network,
    permissions: ['departments.view', 'designations.view', 'staff.view'],
    children: [
      { to: '/departments', label: 'Departments', icon: Building2, permissions: ['departments.view'] },
      { to: '/designations', label: 'Designations', icon: BadgeCheck, permissions: ['designations.view'] },
      { to: '/employees', label: 'Employees', icon: Briefcase, permissions: ['staff.view'] },
    ],
  },
  { to: '/profile', label: 'My Profile', icon: User, always: true },
  { to: '/settings', label: 'Settings', icon: Settings, always: true },
  { to: '/company', label: 'Company Profile', icon: Building2, permissions: ['company.view', 'company.edit'] },
  { to: '/api-keys', label: 'API Keys', icon: KeyRound, permissions: ['api_keys.view', 'api_keys.edit'] },
  { to: '/notifications', label: 'Notifications', icon: Bell, always: true, badge: true },
]

function flattenNavItems(items, out = []) {
  for (const item of items || []) {
    if (item.to) out.push(item)
    if (item.children?.length) flattenNavItems(item.children, out)
  }
  return out
}

export function getRouteAccess(pathname) {
  const flat = flattenNavItems(NAVIGATION)

  const exact = flat.find((i) => i.to === pathname)
  if (exact) return exact

  const sorted = flat
    .filter((i) => i.to && i.to !== '/' && pathname.startsWith(`${i.to}/`))
    .sort((a, b) => b.to.length - a.to.length)

  return sorted[0] || { to: pathname, always: true }
}
