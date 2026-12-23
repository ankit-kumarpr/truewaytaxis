import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PageHeader from '../../components/ui/PageHeader'
import { useToast } from '../../context/ToastContext'
import {
  getNotificationPreferences,
  updateNotificationPreferences,
  PREF_LABELS,
} from '../../api/notifications'

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex items-center justify-between gap-3 cursor-pointer py-2 border-b border-border last:border-0">
      <span>
        <span className="text-[13px] text-text block">{label}</span>
        {hint ? <span className="text-[11px] text-text-secondary">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
          checked ? 'bg-primary' : 'bg-border'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : ''
          }`}
        />
      </button>
    </label>
  )
}

const defaultNotifPrefs = {
  leads: true,
  payments: true,
  drivers: true,
  vehicles: true,
  vendors: true,
  bookings: true,
}

export default function Settings() {
  const [notifications, setNotifications] = useState({ ...defaultNotifPrefs })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const { addToast } = useToast()

  const loadPrefs = useCallback(async () => {
    setLoading(true)
    try {
      const json = await getNotificationPreferences()
      setNotifications({ ...defaultNotifPrefs, ...(json.data || {}) })
    } catch (err) {
      addToast(err.message || 'Failed to load notification prefs', 'error')
    } finally {
      setLoading(false)
    }
  }, [addToast])

  useEffect(() => {
    loadPrefs()
  }, [loadPrefs])

  const save = async () => {
    setSaving(true)
    try {
      await updateNotificationPreferences(notifications)
      addToast('Notification preferences saved', 'success')
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Admin in-app notification preferences."
        actions={
          <button type="button" className="btn btn-primary" disabled={saving || loading} onClick={save}>
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        }
      />

      <div className="card p-5 max-w-lg space-y-1 mb-4">
        <h3 className="text-[15px] font-semibold mb-1">Notification types</h3>
        <p className="text-[12px] text-text-secondary mb-3">
          On = events in header bell / Notifications. Off = that type never shows. Does not change
          customer email, WhatsApp, or SMS.
        </p>
        {loading ? (
          <p className="text-[13px] text-text-secondary py-4">Loading…</p>
        ) : (
          Object.keys(defaultNotifPrefs).map((key) => (
            <Toggle
              key={key}
              checked={Boolean(notifications[key])}
              onChange={(v) => setNotifications({ ...notifications, [key]: v })}
              label={PREF_LABELS[key] || key}
              hint={
                key === 'vendors' && !notifications[key]
                  ? 'Vendor events will not notify you'
                  : undefined
              }
            />
          ))
        )}
      </div>

      <p className="text-[12px] text-text-secondary max-w-lg">
        Company details →{' '}
        <Link to="/company" className="text-primary font-medium">
          Company Profile
        </Link>
        . Integrations →{' '}
        <Link to="/api-keys" className="text-primary font-medium">
          API Keys
        </Link>
        . Service areas →{' '}
        <Link to="/zones" className="text-primary font-medium">
          Zones
        </Link>
        .
      </p>
    </div>
  )
}
