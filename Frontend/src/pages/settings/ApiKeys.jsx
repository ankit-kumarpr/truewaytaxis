import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff, Hash, KeyRound, Mail, Pencil, Shield, Car, MapPinned } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormField from '../../components/ui/FormField'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getApiSettings, updateApiSettings } from '../../api/apiSettings'

function SecretInput({
  label,
  value,
  onChange,
  placeholder,
  helper,
  disabled,
  required,
}) {
  const [show, setShow] = useState(false)
  return (
    <FormField label={label} required={required} helper={helper}>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          className="form-input pr-10"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="new-password"
        />
        <button
          type="button"
          className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Hide' : 'Show'}
        >
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </FormField>
  )
}

function previewId(prefix, middle, nextNumber, padLength = 4) {
  const mid = String(middle || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12)
  const n = Math.max(1, Number(nextNumber) || 1)
  const pad = Math.min(Math.max(Number(padLength) || 4, 3), 8)
  return `${prefix || 'TW'}${mid}${String(n).padStart(pad, '0')}`
}

const emptySeries = {
  employee: { prefix: 'TW', middle: 'EMP', nextNumber: 1, padLength: 4 },
  vendor: { prefix: 'TW', middle: 'VEN', nextNumber: 1, padLength: 4 },
  driver: { prefix: 'TW', middle: 'DRV', nextNumber: 1, padLength: 4 },
  vehicle: { prefix: 'TW', middle: 'VEH', nextNumber: 1, padLength: 4 },
  lead: { prefix: 'TW', middle: 'LED', nextNumber: 1, padLength: 4 },
  customer: { prefix: 'TW', middle: 'CUS', nextNumber: 1, padLength: 4 },
}

export default function ApiKeys() {
  const { can, isSuperAdmin } = useAuth()
  const { addToast } = useToast()
  const canEdit = isSuperAdmin || can('api_keys.edit')

  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)

  const [senderEmail, setSenderEmail] = useState('')
  const [senderPassword, setSenderPassword] = useState('')
  const [hasPassword, setHasPassword] = useState(false)
  const [passwordHint, setPasswordHint] = useState('')

  const [keyId, setKeyId] = useState('')
  const [keySecret, setKeySecret] = useState('')
  const [hasSecret, setHasSecret] = useState(false)
  const [secretHint, setSecretHint] = useState('')

  const [regUsername, setRegUsername] = useState('')
  const [regBaseUrl, setRegBaseUrl] = useState('https://www.regcheck.org.uk/api/reg.asmx')

  const [googleMapsApiKey, setGoogleMapsApiKey] = useState('')
  const [hasGoogleMapsApiKey, setHasGoogleMapsApiKey] = useState(false)
  const [googleMapsApiKeyHint, setGoogleMapsApiKeyHint] = useState('')
  const [geoapifyApiKey, setGeoapifyApiKey] = useState('')
  const [hasGeoapifyApiKey, setHasGeoapifyApiKey] = useState(false)
  const [geoapifyApiKeyHint, setGeoapifyApiKeyHint] = useState('')

  const [idSeries, setIdSeries] = useState(emptySeries)
  const [snapshot, setSnapshot] = useState(null)

  const applyData = useCallback((data) => {
    setSenderEmail(data?.email?.senderEmail || '')
    setHasPassword(Boolean(data?.email?.hasPassword))
    setPasswordHint(data?.email?.passwordHint || '')
    setSenderPassword('')
    setKeyId(data?.razorpay?.keyId || '')
    setHasSecret(Boolean(data?.razorpay?.hasSecret))
    setSecretHint(data?.razorpay?.secretHint || '')
    setKeySecret('')
    setRegUsername(data?.regCheck?.username || '')
    setRegBaseUrl(data?.regCheck?.baseUrl || 'https://www.regcheck.org.uk/api/reg.asmx')
    setHasGoogleMapsApiKey(Boolean(data?.maps?.hasGoogleMapsApiKey))
    setGoogleMapsApiKeyHint(data?.maps?.googleMapsApiKeyHint || '')
    setGoogleMapsApiKey('')
    setHasGeoapifyApiKey(Boolean(data?.maps?.hasGeoapifyApiKey))
    setGeoapifyApiKeyHint(data?.maps?.geoapifyApiKeyHint || '')
    setGeoapifyApiKey('')
    setIdSeries({
      employee: {
        prefix: 'TW',
        middle: data?.idSeries?.employee?.middle || 'EMP',
        nextNumber: data?.idSeries?.employee?.nextNumber || 1,
        padLength: data?.idSeries?.employee?.padLength || 4,
      },
      vendor: {
        prefix: 'TW',
        middle: data?.idSeries?.vendor?.middle || 'VEN',
        nextNumber: data?.idSeries?.vendor?.nextNumber || 1,
        padLength: data?.idSeries?.vendor?.padLength || 4,
      },
      driver: {
        prefix: 'TW',
        middle: data?.idSeries?.driver?.middle || 'DRV',
        nextNumber: data?.idSeries?.driver?.nextNumber || 1,
        padLength: data?.idSeries?.driver?.padLength || 4,
      },
      vehicle: {
        prefix: 'TW',
        middle: data?.idSeries?.vehicle?.middle || 'VEH',
        nextNumber: data?.idSeries?.vehicle?.nextNumber || 1,
        padLength: data?.idSeries?.vehicle?.padLength || 4,
      },
      lead: {
        prefix: 'TW',
        middle: data?.idSeries?.lead?.middle || 'LED',
        nextNumber: data?.idSeries?.lead?.nextNumber || 1,
        padLength: data?.idSeries?.lead?.padLength || 4,
      },
      customer: {
        prefix: 'TW',
        middle: data?.idSeries?.customer?.middle || 'CUS',
        nextNumber: data?.idSeries?.customer?.nextNumber || 1,
        padLength: data?.idSeries?.customer?.padLength || 4,
      },
    })
    setSnapshot(data || null)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const json = await getApiSettings()
      applyData(json.data)
    } catch (err) {
      addToast(err.message || 'Failed to load API settings', 'error')
    } finally {
      setLoading(false)
    }
  }, [addToast, applyData])

  useEffect(() => {
    load()
  }, [load])

  const cancelEdit = () => {
    applyData(snapshot)
    setEditing(false)
  }

  const setSeriesField = (kind, key, value) => {
    setIdSeries((prev) => ({
      ...prev,
      [kind]: { ...prev[kind], [key]: value },
    }))
  }

  const handleSave = async (e) => {
    e?.preventDefault?.()
    if (!senderEmail.trim()) {
      addToast('Sender email is required', 'error')
      return
    }
    if (
      !idSeries.employee.middle.trim() ||
      !idSeries.vendor.middle.trim() ||
      !idSeries.driver.middle.trim() ||
      !idSeries.vehicle.middle.trim() ||
      !idSeries.lead.middle.trim() ||
      !idSeries.customer.middle.trim()
    ) {
      addToast('All ID series middle codes are required', 'error')
      return
    }
    setSaving(true)
    try {
      const body = {
        email: {
          senderEmail: senderEmail.trim(),
        },
        razorpay: {
          keyId: keyId.trim(),
        },
        regCheck: {
          username: regUsername.trim(),
          baseUrl: regBaseUrl.trim() || 'https://www.regcheck.org.uk/api/reg.asmx',
        },
        maps: {},
        idSeries: {
          employee: {
            middle: idSeries.employee.middle.trim(),
            nextNumber: Number(idSeries.employee.nextNumber) || 1,
            padLength: Number(idSeries.employee.padLength) || 4,
          },
          vendor: {
            middle: idSeries.vendor.middle.trim(),
            nextNumber: Number(idSeries.vendor.nextNumber) || 1,
            padLength: Number(idSeries.vendor.padLength) || 4,
          },
          driver: {
            middle: idSeries.driver.middle.trim(),
            nextNumber: Number(idSeries.driver.nextNumber) || 1,
            padLength: Number(idSeries.driver.padLength) || 4,
          },
          vehicle: {
            middle: idSeries.vehicle.middle.trim(),
            nextNumber: Number(idSeries.vehicle.nextNumber) || 1,
            padLength: Number(idSeries.vehicle.padLength) || 4,
          },
          lead: {
            middle: idSeries.lead.middle.trim(),
            nextNumber: Number(idSeries.lead.nextNumber) || 1,
            padLength: Number(idSeries.lead.padLength) || 4,
          },
          customer: {
            middle: idSeries.customer.middle.trim(),
            nextNumber: Number(idSeries.customer.nextNumber) || 1,
            padLength: Number(idSeries.customer.padLength) || 4,
          },
        },
      }
      if (senderPassword.trim()) {
        body.email.senderPassword = senderPassword.trim()
      }
      if (keySecret.trim()) {
        body.razorpay.keySecret = keySecret.trim()
      }
      if (googleMapsApiKey.trim()) {
        body.maps.googleMapsApiKey = googleMapsApiKey.trim()
      }
      if (geoapifyApiKey.trim()) {
        body.maps.geoapifyApiKey = geoapifyApiKey.trim()
      }

      const json = await updateApiSettings(body)
      applyData(json.data)
      setEditing(false)
      addToast('API settings saved', 'success')
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  const empPreview = previewId(
    'TW',
    idSeries.employee.middle,
    idSeries.employee.nextNumber,
    idSeries.employee.padLength
  )
  const venPreview = previewId(
    'TW',
    idSeries.vendor.middle,
    idSeries.vendor.nextNumber,
    idSeries.vendor.padLength
  )
  const drvPreview = previewId(
    'TW',
    idSeries.driver.middle,
    idSeries.driver.nextNumber,
    idSeries.driver.padLength
  )
  const vehPreview = previewId(
    'TW',
    idSeries.vehicle.middle,
    idSeries.vehicle.nextNumber,
    idSeries.vehicle.padLength
  )
  const ledPreview = previewId(
    'TW',
    idSeries.lead.middle,
    idSeries.lead.nextNumber,
    idSeries.lead.padLength
  )
  const cusPreview = previewId(
    'TW',
    idSeries.customer.middle,
    idSeries.customer.nextNumber,
    idSeries.customer.padLength
  )

  return (
    <div>
      <PageHeader
        title="API Keys"
        subtitle="Email, Razorpay, RegCheck, map geocoding (Geoapify), and unique ID series."
        actions={
          canEdit && !editing ? (
            <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>
              <Pencil size={14} /> Edit
            </button>
          ) : null
        }
      />

      {!editing && (
        <div className="space-y-4 max-w-5xl mx-auto w-full">
          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-4 flex items-center gap-2">
              <Mail size={15} className="text-primary" /> Email
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Sender email</p>
                <p className="text-[13px] font-medium break-all">{senderEmail || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Sender password</p>
                <p className="text-[13px] font-medium tracking-wider">
                  {hasPassword ? passwordHint || '••••••••••••' : 'Not set'}
                </p>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-4 flex items-center gap-2">
              <KeyRound size={15} className="text-primary" /> Razorpay
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Key ID</p>
                <p className="text-[13px] font-medium break-all">{keyId || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Key secret</p>
                <p className="text-[13px] font-medium tracking-wider">
                  {hasSecret ? secretHint || '••••••••••••' : 'Not set'}
                </p>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-4 flex items-center gap-2">
              <Car size={15} className="text-primary" /> RegCheck (India RC)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Username</p>
                <p className="text-[13px] font-medium break-all">{regUsername || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Base URL</p>
                <p className="text-[13px] font-medium break-all">{regBaseUrl || '—'}</p>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-4 flex items-center gap-2">
              <MapPinned size={15} className="text-primary" /> Maps / Zones
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Google Maps API key</p>
                <p className="text-[13px] font-medium tracking-wider">
                  {hasGoogleMapsApiKey
                    ? googleMapsApiKeyHint || '••••••••••••'
                    : 'Not set — Google places won’t show'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-text-secondary mb-0.5">Geoapify (optional)</p>
                <p className="text-[13px] font-medium tracking-wider">
                  {hasGeoapifyApiKey ? geoapifyApiKeyHint || '••••••••••••' : 'Not set'}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-[11px] text-text-secondary mb-0.5">Map tiles</p>
                <p className="text-[13px] font-medium">OpenStreetMap (free)</p>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-1 flex items-center gap-2">
              <Hash size={15} className="text-primary" /> Unique ID series
            </h3>
            <p className="text-[12px] text-text-secondary mb-4">
              Format: <span className="font-medium text-text">TW</span> + middle + number (from 0001)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
              <div className="rounded-lg border border-border bg-surface-muted px-3 py-3">
                <p className="text-[11px] text-text-secondary mb-1">Employee</p>
                <p className="text-[15px] font-semibold tracking-wide">{empPreview}</p>
                <p className="text-[11px] text-text-secondary mt-1">
                  Middle: {idSeries.employee.middle || '—'} · Next: {idSeries.employee.nextNumber}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-muted px-3 py-3">
                <p className="text-[11px] text-text-secondary mb-1">Vendor</p>
                <p className="text-[15px] font-semibold tracking-wide">{venPreview}</p>
                <p className="text-[11px] text-text-secondary mt-1">
                  Middle: {idSeries.vendor.middle || '—'} · Next: {idSeries.vendor.nextNumber}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-muted px-3 py-3">
                <p className="text-[11px] text-text-secondary mb-1">Driver</p>
                <p className="text-[15px] font-semibold tracking-wide">{drvPreview}</p>
                <p className="text-[11px] text-text-secondary mt-1">
                  Middle: {idSeries.driver.middle || '—'} · Next: {idSeries.driver.nextNumber}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-muted px-3 py-3">
                <p className="text-[11px] text-text-secondary mb-1">Vehicle</p>
                <p className="text-[15px] font-semibold tracking-wide">{vehPreview}</p>
                <p className="text-[11px] text-text-secondary mt-1">
                  Middle: {idSeries.vehicle.middle || '—'} · Next: {idSeries.vehicle.nextNumber}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-muted px-3 py-3">
                <p className="text-[11px] text-text-secondary mb-1">Lead</p>
                <p className="text-[15px] font-semibold tracking-wide">{ledPreview}</p>
                <p className="text-[11px] text-text-secondary mt-1">
                  Middle: {idSeries.lead.middle || '—'} · Next: {idSeries.lead.nextNumber}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-muted px-3 py-3">
                <p className="text-[11px] text-text-secondary mb-1">Customer</p>
                <p className="text-[15px] font-semibold tracking-wide">{cusPreview}</p>
                <p className="text-[11px] text-text-secondary mt-1">
                  Middle: {idSeries.customer.middle || '—'} · Next: {idSeries.customer.nextNumber}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-primary-light/40 px-4 py-3 flex items-start gap-2 text-[12px] text-text-secondary">
            <Shield size={14} className="text-primary mt-0.5 shrink-0" />
            Secrets are encrypted. Geoapify key (optional) powers zone address search; map drawing works without it. Unique IDs auto-assign on create.
          </div>
        </div>
      )}

      {editing && canEdit && (
        <form onSubmit={handleSave} className="space-y-4 max-w-5xl mx-auto w-full pb-8" noValidate>
          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border flex items-center gap-2">
              <Mail size={15} className="text-primary" /> Email
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <FormField label="Sender email" required className="sm:col-span-2">
                <input
                  type="email"
                  className="form-input"
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="noreply@company.com"
                  autoComplete="off"
                />
              </FormField>
              <SecretInput
                label="Sender password"
                value={senderPassword}
                onChange={setSenderPassword}
                placeholder={hasPassword ? 'Leave blank to keep current' : 'App password / SMTP password'}
                helper={hasPassword ? 'Saved password is set. Enter a new one only to replace it.' : 'Gmail: use an App Password'}
                disabled={saving}
              />
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border flex items-center gap-2">
              <KeyRound size={15} className="text-primary" /> Razorpay
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <FormField label="Razorpay Key ID" className="sm:col-span-2">
                <input
                  className="form-input"
                  value={keyId}
                  onChange={(e) => setKeyId(e.target.value)}
                  placeholder="rzp_live_xxxxx or rzp_test_xxxxx"
                  autoComplete="off"
                />
              </FormField>
              <SecretInput
                label="Razorpay Key Secret"
                value={keySecret}
                onChange={setKeySecret}
                placeholder={hasSecret ? 'Leave blank to keep current' : 'Razorpay secret'}
                helper={hasSecret ? 'Secret is set. Enter a new value only to replace it.' : undefined}
                disabled={saving}
              />
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-1 pb-3 border-b border-border flex items-center gap-2">
              <Car size={15} className="text-primary" /> RegCheck (India RC)
            </h3>
            <p className="text-[12px] text-text-secondary mt-3 mb-4">
              From regcheck.org.uk — used when staff enter a vehicle number (CheckIndia).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <FormField label="Username" required helper="RegCheck account username">
                <input
                  className="form-input"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="YourRegCheckUsername"
                  autoComplete="off"
                  disabled={saving}
                />
              </FormField>
              <FormField
                label="Base URL"
                className="sm:col-span-2"
                helper="Default: https://www.regcheck.org.uk/api/reg.asmx"
              >
                <input
                  className="form-input"
                  value={regBaseUrl}
                  onChange={(e) => setRegBaseUrl(e.target.value.trim())}
                  placeholder="https://www.regcheck.org.uk/api/reg.asmx"
                  autoComplete="off"
                  disabled={saving}
                />
              </FormField>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-1 pb-3 border-b border-border flex items-center gap-2">
              <MapPinned size={15} className="text-primary" /> Maps / Zones
            </h3>
            <p className="text-[12px] text-text-secondary mt-3 mb-4">
              <strong>Google Maps key</strong> (recommended): enable{' '}
              <em>Places API</em> + <em>Geocoding API</em> in Google Cloud so shops / registered places
              appear like Google Maps. Map draw tiles stay free (OpenStreetMap). Geoapify is optional
              backup.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <SecretInput
                label="Google Maps API key"
                value={googleMapsApiKey}
                onChange={setGoogleMapsApiKey}
                placeholder={
                  hasGoogleMapsApiKey ? 'Leave blank to keep current' : 'Paste Google Maps API key'
                }
                helper={
                  hasGoogleMapsApiKey
                    ? 'Key is set. Enter a new value only to replace it.'
                    : 'Required for Google-registered locations'
                }
                disabled={saving}
              />
              <SecretInput
                label="Geoapify API key (optional)"
                value={geoapifyApiKey}
                onChange={setGeoapifyApiKey}
                placeholder={
                  hasGeoapifyApiKey ? 'Leave blank to keep current' : 'Paste Geoapify API key'
                }
                helper="Free alternative if Google key is not set"
                disabled={saving}
              />
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-1 pb-3 border-b border-border flex items-center gap-2">
              <Hash size={15} className="text-primary" /> Unique ID series
            </h3>
            <p className="text-[12px] text-text-secondary mt-3 mb-4">
              Prefix always <strong>TW</strong>. Set the middle code; numbers start from your next value (0001 default).
            </p>

            <div className="space-y-5">
              <div>
                <p className="text-[13px] font-semibold text-text mb-3">Employee</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <FormField label="Prefix">
                    <input className="form-input bg-surface-muted" value="TW" disabled />
                  </FormField>
                  <FormField label="Middle code" required helper="Letters/numbers only">
                    <input
                      className="form-input uppercase"
                      value={idSeries.employee.middle}
                      onChange={(e) =>
                        setSeriesField(
                          'employee',
                          'middle',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
                        )
                      }
                      placeholder="EMP"
                      maxLength={12}
                    />
                  </FormField>
                  <FormField label="Next number" helper="Starts from 1 → 0001">
                    <input
                      type="number"
                      min={1}
                      className="form-input"
                      value={idSeries.employee.nextNumber}
                      onChange={(e) => setSeriesField('employee', 'nextNumber', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Preview">
                    <div className="form-input flex items-center font-semibold tracking-wide bg-surface-muted">
                      {empPreview}
                    </div>
                  </FormField>
                </div>
              </div>

              <div>
                <p className="text-[13px] font-semibold text-text mb-3">Vendor</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <FormField label="Prefix">
                    <input className="form-input bg-surface-muted" value="TW" disabled />
                  </FormField>
                  <FormField label="Middle code" required helper="Letters/numbers only">
                    <input
                      className="form-input uppercase"
                      value={idSeries.vendor.middle}
                      onChange={(e) =>
                        setSeriesField(
                          'vendor',
                          'middle',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
                        )
                      }
                      placeholder="VEN"
                      maxLength={12}
                    />
                  </FormField>
                  <FormField label="Next number" helper="Starts from 1 → 0001">
                    <input
                      type="number"
                      min={1}
                      className="form-input"
                      value={idSeries.vendor.nextNumber}
                      onChange={(e) => setSeriesField('vendor', 'nextNumber', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Preview">
                    <div className="form-input flex items-center font-semibold tracking-wide bg-surface-muted">
                      {venPreview}
                    </div>
                  </FormField>
                </div>
              </div>

              <div>
                <p className="text-[13px] font-semibold text-text mb-3">Driver</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <FormField label="Prefix">
                    <input className="form-input bg-surface-muted" value="TW" disabled />
                  </FormField>
                  <FormField label="Middle code" required helper="Letters/numbers only">
                    <input
                      className="form-input uppercase"
                      value={idSeries.driver.middle}
                      onChange={(e) =>
                        setSeriesField(
                          'driver',
                          'middle',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
                        )
                      }
                      placeholder="DRV"
                      maxLength={12}
                    />
                  </FormField>
                  <FormField label="Next number" helper="Starts from 1 → 0001">
                    <input
                      type="number"
                      min={1}
                      className="form-input"
                      value={idSeries.driver.nextNumber}
                      onChange={(e) => setSeriesField('driver', 'nextNumber', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Preview">
                    <div className="form-input flex items-center font-semibold tracking-wide bg-surface-muted">
                      {drvPreview}
                    </div>
                  </FormField>
                </div>
              </div>

              <div>
                <p className="text-[13px] font-semibold text-text mb-3">Vehicle</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <FormField label="Prefix">
                    <input className="form-input bg-surface-muted" value="TW" disabled />
                  </FormField>
                  <FormField label="Middle code" required helper="Letters/numbers only">
                    <input
                      className="form-input uppercase"
                      value={idSeries.vehicle.middle}
                      onChange={(e) =>
                        setSeriesField(
                          'vehicle',
                          'middle',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
                        )
                      }
                      placeholder="VEH"
                      maxLength={12}
                    />
                  </FormField>
                  <FormField label="Next number" helper="Starts from 1 → 0001">
                    <input
                      type="number"
                      min={1}
                      className="form-input"
                      value={idSeries.vehicle.nextNumber}
                      onChange={(e) => setSeriesField('vehicle', 'nextNumber', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Preview">
                    <div className="form-input flex items-center font-semibold tracking-wide bg-surface-muted">
                      {vehPreview}
                    </div>
                  </FormField>
                </div>
              </div>

              <div>
                <p className="text-[13px] font-semibold text-text mb-3">Lead</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <FormField label="Prefix">
                    <input className="form-input bg-surface-muted" value="TW" disabled />
                  </FormField>
                  <FormField label="Middle code" required helper="Letters/numbers only">
                    <input
                      className="form-input uppercase"
                      value={idSeries.lead.middle}
                      onChange={(e) =>
                        setSeriesField(
                          'lead',
                          'middle',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
                        )
                      }
                      placeholder="LED"
                      maxLength={12}
                    />
                  </FormField>
                  <FormField label="Next number" helper="Starts from 1 → 0001">
                    <input
                      type="number"
                      min={1}
                      className="form-input"
                      value={idSeries.lead.nextNumber}
                      onChange={(e) => setSeriesField('lead', 'nextNumber', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Preview">
                    <div className="form-input flex items-center font-semibold tracking-wide bg-surface-muted">
                      {ledPreview}
                    </div>
                  </FormField>
                </div>
              </div>

              <div>
                <p className="text-[13px] font-semibold text-text mb-3">Customer</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <FormField label="Prefix">
                    <input className="form-input bg-surface-muted" value="TW" disabled />
                  </FormField>
                  <FormField label="Middle code" required helper="Letters/numbers only">
                    <input
                      className="form-input uppercase"
                      value={idSeries.customer.middle}
                      onChange={(e) =>
                        setSeriesField(
                          'customer',
                          'middle',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
                        )
                      }
                      placeholder="CUS"
                      maxLength={12}
                    />
                  </FormField>
                  <FormField label="Next number" helper="Starts from 1 → 0001">
                    <input
                      type="number"
                      min={1}
                      className="form-input"
                      value={idSeries.customer.nextNumber}
                      onChange={(e) => setSeriesField('customer', 'nextNumber', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Preview">
                    <div className="form-input flex items-center font-semibold tracking-wide bg-surface-muted">
                      {cusPreview}
                    </div>
                  </FormField>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={cancelEdit}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
