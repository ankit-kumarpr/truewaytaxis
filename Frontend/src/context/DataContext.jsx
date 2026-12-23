import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { bookings as initialBookings } from '../data/bookings'
import { customers as initialCustomers } from '../data/customers'
import { drivers as initialDrivers } from '../data/drivers'
import { vehicles as initialVehicles } from '../data/vehicles'
import { tours as initialTours } from '../data/tours'
import { trips as initialTrips } from '../data/trips'
import { invoices as initialInvoices } from '../data/invoices'
import { payments as initialPayments } from '../data/payments'
import { notifications as initialNotifications } from '../data/notifications'

const DataContext = createContext(null)
const STORAGE_KEY = 'trueway-crm-data'

function loadStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function DataProvider({ children }) {
  const stored = loadStored()

  const [bookings, setBookings] = useState(stored?.bookings || initialBookings)
  const [customers, setCustomers] = useState(stored?.customers || initialCustomers)
  const [drivers, setDrivers] = useState(stored?.drivers || initialDrivers)
  const [vehicles, setVehicles] = useState(stored?.vehicles || initialVehicles)
  const [tours, setTours] = useState(stored?.tours || initialTours)
  const [trips, setTrips] = useState(stored?.trips || initialTrips)
  const [invoices, setInvoices] = useState(stored?.invoices || initialInvoices)
  const [payments, setPayments] = useState(stored?.payments || initialPayments)
  const [notifications, setNotifications] = useState(stored?.notifications || initialNotifications)

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ bookings, customers, drivers, vehicles, tours, trips, invoices, payments, notifications })
    )
  }, [bookings, customers, drivers, vehicles, tours, trips, invoices, payments, notifications])

  const crud = useCallback((setter) => ({
    add: (item) => setter((prev) => [item, ...prev]),
    update: (id, updates) => setter((prev) => prev.map((item) => (item.id === id ? { ...item, ...updates } : item))),
    remove: (id) => setter((prev) => prev.filter((item) => item.id !== id)),
  }), [])

  const value = useMemo(() => ({
    bookings,
    customers,
    drivers,
    vehicles,
    tours,
    trips,
    invoices,
    payments,
    notifications,
    bookingActions: crud(setBookings),
    customerActions: crud(setCustomers),
    driverActions: crud(setDrivers),
    vehicleActions: crud(setVehicles),
    tourActions: crud(setTours),
    tripActions: crud(setTrips),
    invoiceActions: crud(setInvoices),
    paymentActions: crud(setPayments),
    notificationActions: {
      ...crud(setNotifications),
      markRead: (id) => setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n))),
      markAllRead: () => setNotifications((prev) => prev.map((n) => ({ ...n, read: true }))),
    },
    unreadCount: notifications.filter((n) => !n.read).length,
  }), [bookings, customers, drivers, vehicles, tours, trips, invoices, payments, notifications, crud])

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used within DataProvider')
  return ctx
}
