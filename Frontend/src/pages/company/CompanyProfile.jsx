import { useCallback, useEffect, useState } from 'react'
import { Building2, CreditCard, FileText, MapPin, Pencil, QrCode, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormField from '../../components/ui/FormField'
import RichTextEditor from '../../components/ui/RichTextEditor'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  getCompany,
  saveCompany,
  buildCompanyFormData,
} from '../../api/company'
import { sanitizeHtml } from '../../utils/sanitizeHtml'

const MAX_BYTES = 2 * 1024 * 1024
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])

const emptyAddress = {
  street: '',
  locality: '',
  city: '',
  state: '',
  pincode: '',
}

const emptyBank = {
  bankName: '',
  ifscCode: '',
  accountNumber: '',
  accountHolder: '',
  upiId: '',
}

function hasTermsHtml(html) {
  if (!html) return false
  const text = String(html).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
  return text.length > 0
}

function ImageField({
  label,
  url,
  file,
  pendingRemove,
  onPick,
  onRemove,
  disabled,
}) {
  const [preview, setPreview] = useState('')

  useEffect(() => {
    if (file) {
      const objectUrl = URL.createObjectURL(file)
      setPreview(objectUrl)
      return () => URL.revokeObjectURL(objectUrl)
    }
    if (pendingRemove) {
      setPreview('')
      return undefined
    }
    setPreview(url || '')
    return undefined
  }, [file, url, pendingRemove])

  return (
    <FormField label={label}>
      <div className="flex items-start gap-3">
        <div className="w-24 h-24 rounded-lg border border-border bg-surface-muted flex items-center justify-center overflow-hidden shrink-0">
          {preview ? (
            <img src={preview} alt={label} className="w-full h-full object-contain" />
          ) : (
            <span className="text-[11px] text-text-secondary">No image</span>
          )}
        </div>
        <div className="flex flex-col gap-2 min-w-0 flex-1">
          <input
            type="file"
            className="form-input"
            accept=".jpg,.jpeg,.png,.webp,.avif,image/*"
            disabled={disabled}
            onChange={(e) => onPick(e.target.files?.[0] || null)}
          />
          {(preview || file || (url && !pendingRemove)) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm text-danger w-fit"
              disabled={disabled}
              onClick={onRemove}
            >
              <Trash2 size={14} /> Remove
            </button>
          )}
          <p className="text-[11px] text-text-secondary">JPG / PNG / WEBP — max 2MB</p>
        </div>
      </div>
    </FormField>
  )
}

export default function CompanyProfile() {
  const { can, isSuperAdmin } = useAuth()
  const { addToast } = useToast()
  const canEdit = isSuperAdmin || can('company.edit')

  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [gstNumber, setGstNumber] = useState('')
  const [blockPastTravelTime, setBlockPastTravelTime] = useState(true)
  const [leadTimeBufferMinutes, setLeadTimeBufferMinutes] = useState('5')
  const [timezone, setTimezone] = useState('Asia/Kolkata')
  const [termsAndConditions, setTermsAndConditions] = useState('')
  const [address, setAddress] = useState(emptyAddress)
  const [bank, setBank] = useState(emptyBank)
  const [logoUrl, setLogoUrl] = useState('')
  const [qrUrl, setQrUrl] = useState('')
  const [logoFile, setLogoFile] = useState(null)
  const [qrFile, setQrFile] = useState(null)
  const [removeLogo, setRemoveLogo] = useState(false)
  const [removeQrCode, setRemoveQrCode] = useState(false)
  const [snapshot, setSnapshot] = useState(null)

  const applyData = useCallback((data) => {
    setName(data?.name || '')
    setPhone(data?.phone || '')
    setEmail(data?.email || '')
    setWebsite(data?.website || '')
    setGstNumber(data?.gstNumber || '')
    setBlockPastTravelTime(data?.blockPastTravelTime !== false)
    setLeadTimeBufferMinutes(
      data?.leadTimeBufferMinutes != null && data.leadTimeBufferMinutes !== ''
        ? String(data.leadTimeBufferMinutes)
        : '5'
    )
    setTimezone(data?.timezone || 'Asia/Kolkata')
    setTermsAndConditions(sanitizeHtml(data?.termsAndConditions || ''))
    setAddress({
      street: data?.registeredAddress?.street || '',
      locality: data?.registeredAddress?.locality || '',
      city: data?.registeredAddress?.city || '',
      state: data?.registeredAddress?.state || '',
      pincode: data?.registeredAddress?.pincode || '',
    })
    setBank({
      bankName: data?.bankDetails?.bankName || '',
      ifscCode: data?.bankDetails?.ifscCode || '',
      accountNumber: data?.bankDetails?.accountNumber || '',
      accountHolder: data?.bankDetails?.accountHolder || '',
      upiId: data?.bankDetails?.upiId || '',
    })
    setLogoUrl(data?.logo?.url || '')
    setQrUrl(data?.qrCode?.url || '')
    setLogoFile(null)
    setQrFile(null)
    setRemoveLogo(false)
    setRemoveQrCode(false)
    setSnapshot(data || null)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const json = await getCompany()
      applyData(json.data)
    } catch (err) {
      addToast(err.message || 'Failed to load company profile', 'error')
    } finally {
      setLoading(false)
    }
  }, [addToast, applyData])

  useEffect(() => {
    load()
  }, [load])

  const pickImage = (file, setter, clearRemove) => {
    if (!file) {
      setter(null)
      return
    }
    if (!IMAGE_TYPES.has(file.type)) {
      addToast('Only JPG, PNG, WEBP or AVIF allowed', 'error')
      return
    }
    if (file.size > MAX_BYTES) {
      addToast('Image must be 2 MB or smaller', 'error')
      return
    }
    clearRemove(false)
    setter(file)
  }

  const cancelEdit = () => {
    applyData(snapshot)
    setEditing(false)
  }

  const handleSave = async (e) => {
    e?.preventDefault?.()
    if (!name.trim()) {
      addToast('Company name is required', 'error')
      return
    }
    const bufferMins = Number(leadTimeBufferMinutes)
    if (!Number.isFinite(bufferMins) || bufferMins < 0 || bufferMins > 1440) {
      addToast('Lead time buffer must be between 0 and 1440 minutes', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = buildCompanyFormData({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        website: website.trim(),
        gstNumber: gstNumber.trim(),
        blockPastTravelTime,
        leadTimeBufferMinutes: Math.round(bufferMins),
        timezone: timezone.trim() || 'Asia/Kolkata',
        termsAndConditions: sanitizeHtml(termsAndConditions),
        registeredAddress: {
          street: address.street.trim(),
          locality: address.locality.trim(),
          city: address.city.trim(),
          state: address.state.trim(),
          pincode: address.pincode.trim(),
        },
        bankDetails: {
          bankName: bank.bankName.trim(),
          ifscCode: bank.ifscCode.trim().toUpperCase(),
          accountNumber: bank.accountNumber.trim(),
          accountHolder: bank.accountHolder.trim(),
          upiId: bank.upiId.trim().toLowerCase(),
        },
        logoFile: logoFile || undefined,
        qrCodeFile: qrFile || undefined,
        removeLogo: removeLogo && !logoFile,
        removeQrCode: removeQrCode && !qrFile,
      })
      const json = await saveCompany(payload)
      applyData(json.data)
      setEditing(false)
      addToast('Company profile saved', 'success')
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  const addrLine = [address.street, address.locality, address.city, address.state, address.pincode]
    .filter(Boolean)
    .join(', ')

  return (
    <div>
      <PageHeader
        title="Company Profile"
        subtitle="Logo, GST, bank (UPI), terms & conditions, and payment QR."
        actions={
          canEdit && !editing ? (
            <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>
              <Pencil size={14} /> Edit profile
            </button>
          ) : null
        }
      />

      {!editing && (
        <div className="space-y-4 max-w-5xl mx-auto w-full">
          <div className="card p-5 flex flex-col sm:flex-row gap-4 items-start">
            <div className="w-20 h-20 rounded-xl border border-border bg-surface-muted overflow-hidden flex items-center justify-center shrink-0">
              {logoUrl ? (
                <img src={logoUrl} alt="Logo" className="w-full h-full object-contain" />
              ) : (
                <Building2 size={28} className="text-primary" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-[18px] font-semibold text-text">{name || 'Company name not set'}</h2>
              <p className="text-[12px] text-text-secondary mt-1">GST: {gstNumber || '—'}</p>
              <p className="text-[12px] text-text-secondary mt-0.5">
                Lead travel: {blockPastTravelTime ? `min ${leadTimeBufferMinutes || 5} min ahead` : 'past allowed'}{' '}
                · {timezone || 'Asia/Kolkata'}
              </p>
              <p className="text-[12px] text-text-secondary mt-0.5">
                {[phone, email, website].filter(Boolean).join(' · ') || 'No contact details'}
              </p>
              <p className="text-[12px] text-text-secondary mt-2 flex items-start gap-1.5">
                <MapPin size={13} className="mt-0.5 shrink-0" />
                <span>{addrLine || 'Address not set'}</span>
              </p>
            </div>
            {qrUrl && (
              <div className="w-24 h-24 rounded-xl border border-border overflow-hidden shrink-0 bg-white">
                <img src={qrUrl} alt="QR" className="w-full h-full object-contain" />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              ['Block past travel time', blockPastTravelTime ? 'Yes' : 'No'],
              ['Lead time buffer', `${leadTimeBufferMinutes || 5} min`],
              ['Timezone', timezone || 'Asia/Kolkata'],
              ['Bank name', bank.bankName],
              ['IFSC', bank.ifscCode],
              ['Account number', bank.accountNumber],
              ['Account holder', bank.accountHolder],
              ['UPI ID', bank.upiId],
              ['Street', address.street],
              ['Locality', address.locality],
              ['City', address.city],
              ['State', address.state],
              ['Pincode', address.pincode],
            ].map(([label, value]) => (
              <div key={label} className="card p-4">
                <p className="text-[11px] text-text-secondary mb-0.5">{label}</p>
                <p className="text-[13px] font-medium break-all">{value || '—'}</p>
              </div>
            ))}
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-3 flex items-center gap-2">
              <FileText size={15} className="text-primary" /> Terms & conditions
            </h3>
            {hasTermsHtml(termsAndConditions) ? (
              <div
                className="prose-terms"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(termsAndConditions) }}
              />
            ) : (
              <p className="text-[13px] text-text-secondary">No terms added yet.</p>
            )}
          </div>
        </div>
      )}

      {editing && canEdit && (
        <form onSubmit={handleSave} className="space-y-4 max-w-5xl mx-auto w-full pb-8" noValidate>
          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border flex items-center gap-2">
              <Building2 size={15} className="text-primary" /> Company
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <FormField label="Company name" required className="xl:col-span-2">
                <input
                  className="form-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Trueway Taxis"
                />
              </FormField>
              <FormField label="GST number">
                <input
                  className="form-input uppercase"
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                  placeholder="22AAAAA0000A1Z5"
                />
              </FormField>
              <FormField
                label="Block past travel time"
                helper="When on, leads cannot use past / too-soon travel date+time"
              >
                <label className="inline-flex items-center gap-2 text-[13px] mt-2">
                  <input
                    type="checkbox"
                    checked={blockPastTravelTime}
                    onChange={(e) => setBlockPastTravelTime(e.target.checked)}
                  />
                  Enabled
                </label>
              </FormField>
              <FormField
                label="Lead time buffer (minutes)"
                helper="Earliest allowed = now + this many minutes (e.g. 5)"
              >
                <input
                  className="form-input"
                  type="number"
                  min={0}
                  max={1440}
                  step="1"
                  value={leadTimeBufferMinutes}
                  onChange={(e) => setLeadTimeBufferMinutes(e.target.value)}
                  placeholder="5"
                  disabled={!blockPastTravelTime}
                />
              </FormField>
              <FormField label="Timezone" helper="Used for travel date/time checks">
                <select
                  className="form-input"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                  <option value="UTC">UTC</option>
                </select>
              </FormField>
              <FormField label="Phone">
                <input
                  className="form-input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit phone"
                />
              </FormField>
              <FormField label="Email">
                <input
                  className="form-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ops@company.com"
                />
              </FormField>
              <FormField label="Website">
                <input
                  className="form-input"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://company.com"
                />
              </FormField>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border flex items-center gap-2">
              <MapPin size={15} className="text-primary" /> Registered address
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <FormField label="Street address">
                <input
                  className="form-input"
                  value={address.street}
                  onChange={(e) => setAddress((a) => ({ ...a, street: e.target.value }))}
                  placeholder="House / street"
                />
              </FormField>
              <FormField label="Locality">
                <input
                  className="form-input"
                  value={address.locality}
                  onChange={(e) => setAddress((a) => ({ ...a, locality: e.target.value }))}
                  placeholder="Area / locality"
                />
              </FormField>
              <FormField label="City">
                <input
                  className="form-input"
                  value={address.city}
                  onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))}
                  placeholder="City"
                />
              </FormField>
              <FormField label="State">
                <input
                  className="form-input"
                  value={address.state}
                  onChange={(e) => setAddress((a) => ({ ...a, state: e.target.value }))}
                  placeholder="State"
                />
              </FormField>
              <FormField label="Pincode">
                <input
                  className="form-input"
                  value={address.pincode}
                  onChange={(e) => setAddress((a) => ({ ...a, pincode: e.target.value }))}
                  placeholder="6-digit pincode"
                />
              </FormField>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border flex items-center gap-2">
              <CreditCard size={15} className="text-primary" /> Bank details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <FormField label="Bank name">
                <input
                  className="form-input"
                  value={bank.bankName}
                  onChange={(e) => setBank((b) => ({ ...b, bankName: e.target.value }))}
                  placeholder="e.g. HDFC Bank"
                />
              </FormField>
              <FormField label="IFSC code">
                <input
                  className="form-input uppercase"
                  value={bank.ifscCode}
                  onChange={(e) => setBank((b) => ({ ...b, ifscCode: e.target.value.toUpperCase() }))}
                  placeholder="HDFC0001234"
                />
              </FormField>
              <FormField label="Account number">
                <input
                  className="form-input"
                  value={bank.accountNumber}
                  onChange={(e) => setBank((b) => ({ ...b, accountNumber: e.target.value }))}
                  placeholder="Account number"
                />
              </FormField>
              <FormField label="Account holder">
                <input
                  className="form-input"
                  value={bank.accountHolder}
                  onChange={(e) => setBank((b) => ({ ...b, accountHolder: e.target.value }))}
                  placeholder="Account holder name"
                />
              </FormField>
              <FormField label="UPI ID">
                <input
                  className="form-input lowercase"
                  value={bank.upiId}
                  onChange={(e) => setBank((b) => ({ ...b, upiId: e.target.value.toLowerCase() }))}
                  placeholder="name@upi"
                />
              </FormField>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border flex items-center gap-2">
              <FileText size={15} className="text-primary" /> Terms & conditions
            </h3>
            <RichTextEditor
              value={termsAndConditions}
              onChange={setTermsAndConditions}
              placeholder="Write booking / cancellation / payment terms…"
              disabled={saving}
            />
          </div>

          <div className="card p-5">
            <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border flex items-center gap-2">
              <QrCode size={15} className="text-primary" /> Logo & QR code
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <ImageField
                label="Company logo"
                url={logoUrl}
                file={logoFile}
                pendingRemove={removeLogo}
                disabled={saving}
                onPick={(f) => pickImage(f, setLogoFile, setRemoveLogo)}
                onRemove={() => {
                  setLogoFile(null)
                  setRemoveLogo(true)
                }}
              />
              <ImageField
                label="Payment QR code"
                url={qrUrl}
                file={qrFile}
                pendingRemove={removeQrCode}
                disabled={saving}
                onPick={(f) => pickImage(f, setQrFile, setRemoveQrCode)}
                onRemove={() => {
                  setQrFile(null)
                  setRemoveQrCode(true)
                }}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={cancelEdit}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
