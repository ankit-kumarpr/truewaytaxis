import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormField from '../../components/ui/FormField'
import { useToast } from '../../context/ToastContext'
import { createDriver, getDriver, updateDriver } from '../../api/drivers'
import { listVendors } from '../../api/vendors'

const MAX_DOC_BYTES = 5 * 1024 * 1024
const ALLOWED_DOC_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'application/pdf',
])

const emptyForm = {
  name: '',
  email: '',
  phone: '',
  licenseNumber: '',
  aadhaarNumber: '',
  vendor: '',
  status: 'ACTIVE',
  address: {
    street: '',
    locality: '',
    city: '',
    state: '',
    pincode: '',
  },
}

function onlyDigits(value, max) {
  return String(value || '').replace(/\D/g, '').slice(0, max)
}

function newOtherRow() {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', file: null }
}

function validateFile(file) {
  if (!file) return null
  if (!ALLOWED_DOC_TYPES.has(file.type)) return 'Only JPG, PNG or PDF allowed'
  if (file.size > MAX_DOC_BYTES) return 'Each file must be 5 MB or smaller'
  return null
}

export default function DriverForm() {
  const { code } = useParams()
  const isEdit = Boolean(code)
  const navigate = useNavigate()
  const { addToast } = useToast()

  const [form, setForm] = useState(emptyForm)
  const [vendors, setVendors] = useState([])
  const [aadhaarFile, setAadhaarFile] = useState(null)
  const [dlFile, setDlFile] = useState(null)
  const [otherDocs, setOtherDocs] = useState([newOtherRow()])
  const [existingDocs, setExistingDocs] = useState([])
  const [removeDocumentIds, setRemoveDocumentIds] = useState([])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(isEdit)

  useEffect(() => {
    listVendors({ status: 'ACTIVE', limit: 100, page: 1 })
      .then((json) => setVendors(Array.isArray(json.data) ? json.data : []))
      .catch(() => setVendors([]))
  }, [])

  useEffect(() => {
    if (!isEdit) return undefined
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await getDriver(code)
        const d = json.data
        if (!d || cancelled) return
        setForm({
          name: d.name || '',
          email: d.email || '',
          phone: d.phone || '',
          licenseNumber: d.licenseNumber || '',
          aadhaarNumber: d.aadhaarNumber || '',
          vendor: d.vendor?.code || '',
          status: d.status || 'ACTIVE',
          address: {
            street: d.address?.street || '',
            locality: d.address?.locality || '',
            city: d.address?.city || '',
            state: d.address?.state || '',
            pincode: d.address?.pincode || '',
          },
        })
        setExistingDocs(Array.isArray(d.documents) ? d.documents : [])
        setRemoveDocumentIds([])
        setAadhaarFile(null)
        setDlFile(null)
        setOtherDocs([newOtherRow()])
      } catch (err) {
        if (!cancelled) {
          addToast(err.message || 'Failed to load driver', 'error')
          navigate('/drivers')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [code, isEdit, addToast, navigate])

  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const setAddress = (key, value) => {
    setForm((f) => ({ ...f, address: { ...f.address, [key]: value } }))
    if (errors[`address.${key}`]) setErrors((e) => ({ ...e, [`address.${key}`]: undefined }))
  }

  const docKey = (d) => d?.id || d?._id

  const existingByKey = useMemo(() => {
    const map = {}
    for (const d of existingDocs) {
      if (removeDocumentIds.includes(String(docKey(d)))) continue
      if (d.key === 'other') continue
      map[d.key] = d
    }
    return map
  }, [existingDocs, removeDocumentIds])

  const existingOthers = useMemo(
    () =>
      existingDocs.filter(
        (d) => d.key === 'other' && !removeDocumentIds.includes(String(docKey(d)))
      ),
    [existingDocs, removeDocumentIds]
  )

  const onPickFixed = (kind, fileList) => {
    const file = fileList?.[0] || null
    if (!file) {
      if (kind === 'aadhaar') setAadhaarFile(null)
      else setDlFile(null)
      return
    }
    const err = validateFile(file)
    if (err) {
      addToast(err, 'error')
      return
    }
    if (kind === 'aadhaar') setAadhaarFile(file)
    else setDlFile(file)
  }

  const validate = () => {
    const next = {}
    if (!form.name.trim()) next.name = 'Required'
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Invalid email'
    }
    if (form.phone.length !== 10) next.phone = 'Must be 10 digits'
    if (!form.licenseNumber.trim()) next.licenseNumber = 'Required'
    if (form.aadhaarNumber.length !== 12) next.aadhaarNumber = 'Must be 12 digits'
    if (!form.address.street.trim()) next['address.street'] = 'Required'
    if (!form.address.locality.trim()) next['address.locality'] = 'Required'
    if (!form.address.city.trim()) next['address.city'] = 'Required'
    if (!form.address.state.trim()) next['address.state'] = 'Required'
    if (form.address.pincode.length !== 6) next['address.pincode'] = 'Must be 6 digits'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) {
      addToast('Please fix the highlighted fields', 'error')
      return
    }

    for (const row of otherDocs) {
      if (row.file && !String(row.name || '').trim()) {
        addToast('Enter a name for each other document', 'error')
        return
      }
    }

    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone,
        licenseNumber: form.licenseNumber.trim(),
        aadhaarNumber: form.aadhaarNumber,
        vendor: form.vendor || '',
        status: form.status,
        address: {
          street: form.address.street.trim(),
          locality: form.address.locality.trim(),
          city: form.address.city.trim(),
          state: form.address.state.trim(),
          pincode: form.address.pincode,
        },
        aadhaarFile,
        drivingLicenceFile: dlFile,
        otherDocuments: otherDocs.filter((d) => d.file),
        removeDocumentIds: isEdit ? removeDocumentIds : [],
      }

      if (isEdit) {
        await updateDriver(code, payload)
        addToast('Driver updated', 'success')
        navigate(`/drivers/${code}`)
      } else {
        const json = await createDriver(payload)
        addToast('Driver registered (unverified)', 'success')
        const next = json.data?.code
        navigate(next ? `/drivers/${next}` : '/drivers')
      }
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  return (
    <div>
      <PageHeader
        title={isEdit ? 'Edit Driver' : 'Register Driver'}
        subtitle="Driver details, address, licence / Aadhaar and documents."
        actions={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate(isEdit ? `/drivers/${code}` : '/drivers')}
          >
            <ArrowLeft size={14} /> Back
          </button>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-4 max-w-5xl mx-auto w-full" noValidate>
        <div className="card p-5">
          <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border">
            Basic information
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            <FormField label="Driver name" required error={errors.name}>
              <input
                className="form-input"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="Full name"
              />
            </FormField>
            <FormField label="Email (optional)" error={errors.email}>
              <input
                type="email"
                className="form-input"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                placeholder="driver@email.com"
              />
            </FormField>
            <FormField label="Phone" required error={errors.phone}>
              <input
                className="form-input"
                inputMode="numeric"
                maxLength={10}
                value={form.phone}
                onChange={(e) => set('phone', onlyDigits(e.target.value, 10))}
                placeholder="10 digits"
              />
            </FormField>
            <FormField label="Driving licence number" required error={errors.licenseNumber}>
              <input
                className="form-input uppercase"
                value={form.licenseNumber}
                onChange={(e) => set('licenseNumber', e.target.value.toUpperCase())}
                placeholder="DL number"
              />
            </FormField>
            <FormField label="Aadhaar number" required error={errors.aadhaarNumber}>
              <input
                className="form-input"
                inputMode="numeric"
                maxLength={12}
                value={form.aadhaarNumber}
                onChange={(e) => set('aadhaarNumber', onlyDigits(e.target.value, 12))}
                placeholder="12 digits"
              />
            </FormField>
            <FormField
              label="Assign vendor (optional)"
              helper="One driver can be linked to only one vendor"
            >
              <select
                className="form-input"
                value={form.vendor}
                onChange={(e) => set('vendor', e.target.value)}
              >
                <option value="">No vendor / Unassigned</option>
                {vendors.map((v) => (
                  <option key={v.code} value={v.code}>
                    {v.name}
                    {v.uniqueId ? ` (${v.uniqueId})` : ''}
                  </option>
                ))}
              </select>
            </FormField>
            {isEdit && (
              <FormField label="Status">
                <select
                  className="form-input"
                  value={form.status}
                  onChange={(e) => set('status', e.target.value)}
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </FormField>
            )}
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-[15px] font-semibold text-text mb-4 pb-3 border-b border-border">
            Address
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            <FormField label="Street" required error={errors['address.street']} className="sm:col-span-2">
              <input
                className="form-input"
                value={form.address.street}
                onChange={(e) => setAddress('street', e.target.value)}
              />
            </FormField>
            <FormField label="Locality" required error={errors['address.locality']}>
              <input
                className="form-input"
                value={form.address.locality}
                onChange={(e) => setAddress('locality', e.target.value)}
              />
            </FormField>
            <FormField label="City" required error={errors['address.city']}>
              <input
                className="form-input"
                value={form.address.city}
                onChange={(e) => setAddress('city', e.target.value)}
              />
            </FormField>
            <FormField label="State" required error={errors['address.state']}>
              <input
                className="form-input"
                value={form.address.state}
                onChange={(e) => setAddress('state', e.target.value)}
              />
            </FormField>
            <FormField label="PIN code" required error={errors['address.pincode']}>
              <input
                className="form-input"
                inputMode="numeric"
                maxLength={6}
                value={form.address.pincode}
                onChange={(e) => setAddress('pincode', onlyDigits(e.target.value, 6))}
                placeholder="6 digits"
              />
            </FormField>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-[15px] font-semibold text-text mb-1 pb-3 border-b border-border">
            Documents
          </h3>
          <p className="text-[12px] text-text-secondary mt-3 mb-4">
            JPG / PNG / PDF, max 5MB. Files upload to Cloudinary.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
            <FormField label="Aadhaar card (image/PDF)">
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                className="form-input py-2"
                onChange={(e) => onPickFixed('aadhaar', e.target.files)}
              />
              {aadhaarFile ? (
                <p className="form-helper mt-1">{aadhaarFile.name}</p>
              ) : existingByKey.aadhaar ? (
                <div className="mt-1 flex items-center gap-2 text-[12px]">
                  <a href={existingByKey.aadhaar.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    Current file
                  </a>
                  <button
                    type="button"
                    className="text-danger"
                    onClick={() => setRemoveDocumentIds((ids) => [...ids, String(docKey(existingByKey.aadhaar))])}
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </FormField>

            <FormField label="Driving licence (image/PDF)">
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                className="form-input py-2"
                onChange={(e) => onPickFixed('dl', e.target.files)}
              />
              {dlFile ? (
                <p className="form-helper mt-1">{dlFile.name}</p>
              ) : existingByKey.drivingLicence ? (
                <div className="mt-1 flex items-center gap-2 text-[12px]">
                  <a
                    href={existingByKey.drivingLicence.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary hover:underline"
                  >
                    Current file
                  </a>
                  <button
                    type="button"
                    className="text-danger"
                    onClick={() =>
                      setRemoveDocumentIds((ids) => [
                        ...ids,
                        String(docKey(existingByKey.drivingLicence)),
                      ])
                    }
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </FormField>
          </div>

          <div className="flex items-center justify-between mb-3">
            <p className="text-[13px] font-semibold text-text">Other documents</p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setOtherDocs((prev) => [...prev, newOtherRow()])}
            >
              <Plus size={14} /> Add
            </button>
          </div>

          <div className="space-y-3">
            {otherDocs.map((row) => (
              <div key={row.id} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                <FormField label="Document name">
                  <input
                    className="form-input"
                    value={row.name}
                    onChange={(e) =>
                      setOtherDocs((prev) =>
                        prev.map((d) => (d.id === row.id ? { ...d, name: e.target.value } : d))
                      )
                    }
                    placeholder="e.g. Police verification"
                  />
                </FormField>
                <FormField label="File">
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                    className="form-input py-2"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null
                      if (file) {
                        const err = validateFile(file)
                        if (err) {
                          addToast(err, 'error')
                          return
                        }
                      }
                      setOtherDocs((prev) =>
                        prev.map((d) => (d.id === row.id ? { ...d, file } : d))
                      )
                    }}
                  />
                </FormField>
                <button
                  type="button"
                  className="btn btn-ghost text-danger mb-0.5"
                  onClick={() =>
                    setOtherDocs((prev) =>
                      prev.length <= 1 ? [newOtherRow()] : prev.filter((d) => d.id !== row.id)
                    )
                  }
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {existingOthers.length > 0 && (
            <ul className="mt-4 space-y-2">
              {existingOthers.map((d) => (
                <li key={docKey(d)} className="flex items-center justify-between gap-2 text-[12px]">
                  <a href={d.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {d.name || d.originalName || 'Document'}
                  </a>
                  <button
                    type="button"
                    className="text-danger"
                    onClick={() => setRemoveDocumentIds((ids) => [...ids, String(docKey(d))])}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex justify-end gap-2 pb-6">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={saving}
            onClick={() => navigate(isEdit ? `/drivers/${code}` : '/drivers')}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Update driver' : 'Register driver'}
          </button>
        </div>
      </form>
    </div>
  )
}
