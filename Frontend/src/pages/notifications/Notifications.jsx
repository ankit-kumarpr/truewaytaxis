import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, Trash2, RefreshCw } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import EmptyState from '../../components/ui/EmptyState'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useNotifications } from '../../context/NotificationContext'
import { useToast } from '../../context/ToastContext'

const typeColors = {
  LEADS: 'bg-primary-light text-primary',
  PAYMENTS: 'bg-success-bg text-success',
  DRIVERS: 'bg-info-bg text-info',
  VEHICLES: 'bg-warning-bg text-warning',
  VENDORS: 'bg-[#F3F4F6] text-[#6B7280]',
  BOOKINGS: 'bg-success-bg text-success',
}

function timeAgo(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export default function Notifications() {
  const {
    notifications,
    unreadCount,
    markRead,
    markAllRead,
    remove,
    removeAll,
    refresh,
    loading,
  } = useNotifications()
  const { addToast } = useToast()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('All')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)
  const [deletingAll, setDeletingAll] = useState(false)

  const filtered = useMemo(() => {
    const rows = notifications.filter((n) => {
      const q = search.toLowerCase()
      const match =
        !q ||
        n.title?.toLowerCase().includes(q) ||
        n.message?.toLowerCase().includes(q)
      return match && (type === 'All' || n.type === type)
    })
    // Unread first on load / list
    return [...rows].sort((a, b) => Number(!a.read) - Number(!b.read) || 0)
  }, [notifications, search, type])

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={`${unreadCount} unread · admin in-app only (customer email/WA/SMS unchanged).`}
        actions={
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => refresh()}
              title="Refresh"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
            {unreadCount > 0 ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  markAllRead()
                  addToast('All marked as read', 'success')
                }}
              >
                <CheckCheck size={14} /> Mark all read
              </button>
            ) : null}
            {notifications.length > 0 ? (
              <button
                type="button"
                className="btn btn-secondary text-danger"
                disabled={deletingAll}
                onClick={() => setConfirmDeleteAll(true)}
              >
                <Trash2 size={14} /> Delete all
              </button>
            ) : null}
          </div>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search notifications..."
          className="flex-1 max-w-sm"
        />
        <FilterDropdown
          value={type}
          onChange={setType}
          className="w-full sm:w-44"
          options={[
            { value: 'All', label: 'All types' },
            { value: 'LEADS', label: 'Leads' },
            { value: 'PAYMENTS', label: 'Payments' },
            { value: 'BOOKINGS', label: 'Bookings' },
            { value: 'DRIVERS', label: 'Drivers' },
            { value: 'VEHICLES', label: 'Vehicles' },
            { value: 'VENDORS', label: 'Vendors' },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Bell}
            title="No notifications"
            description="When a type is ON in Settings → Notifications, new events appear here."
          />
        </div>
      ) : (
        <div className="card overflow-hidden divide-y divide-border">
          {filtered.map((n) => (
            <div
              key={n.id}
              className={`flex items-start gap-3 px-4 py-3.5 hover:bg-bg transition-colors cursor-pointer ${
                !n.read ? 'bg-primary-light/30' : ''
              }`}
              onClick={() => {
                markRead(n.id)
                if (n.link) navigate(n.link)
              }}
            >
              {!n.read && <span className="w-2 h-2 rounded-full bg-primary mt-1.5 shrink-0" />}
              <div className={`flex-1 min-w-0 ${n.read ? 'ml-4' : ''}`}>
                <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                  <p className="text-[13px] font-medium text-text">{n.title}</p>
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                      typeColors[n.type] || typeColors.VENDORS
                    }`}
                  >
                    {n.type}
                  </span>
                </div>
                <p className="text-[12px] text-text-secondary">{n.message}</p>
                <p className="text-[10px] text-text-secondary mt-1">{timeAgo(n.createdAt)}</p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm px-1.5 text-text-secondary hover:text-danger shrink-0"
                onClick={(e) => {
                  e.stopPropagation()
                  setDeleteTarget(n)
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmationDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          remove(deleteTarget.id)
          addToast('Notification deleted', 'success')
          setDeleteTarget(null)
        }}
        title="Delete Notification"
        message="Remove this notification?"
        danger
      />

      <ConfirmationDialog
        open={confirmDeleteAll}
        onClose={() => setConfirmDeleteAll(false)}
        onConfirm={async () => {
          setDeletingAll(true)
          try {
            await removeAll()
            addToast('All notifications deleted', 'success')
            setConfirmDeleteAll(false)
          } catch (err) {
            addToast(err.message || 'Delete all failed', 'error')
          } finally {
            setDeletingAll(false)
          }
        }}
        title="Delete all notifications"
        message="This will permanently remove all your notifications. Continue?"
        confirmLabel={deletingAll ? 'Deleting…' : 'Delete all'}
        danger
      />
    </div>
  )
}
