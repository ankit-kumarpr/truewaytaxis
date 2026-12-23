import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormSection from '../../components/ui/FormSection'
import FormField from '../../components/ui/FormField'
import { useToast } from '../../context/ToastContext'
import {
  createCustomer,
  getCustomer,
  updateCustomer,
  buildCustomerFormData,
  CUSTOMER_TYPES,
  CUSTOMER_STATUSES,
} from '../../api/customers'

const emptyForm = {
  name: '',
  phone: '',
  email: '',
  altPhone: '',
  locality: '',
  city: '',
  state: '',
  pincode: '',
  address: '',
  customerType: 'UNVERIFIED',
  status: 'ACTIVE',
  notes: '',
}

const ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf'
const MAX_BYTES = 5 * 1024 * 1024

function onlyDigits(value, max) {
  return String(value || '').replace(/\D/g, '').slice(0, max)
}

function newDocRow() {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: '', file: null }
}

function validateFile(file) {
  if (!file) return null
  if (file.size > MAX_BYTES) return 'Each file must be 5 MB or smaller'
  const ok =
    /^(image\/(jpeg|png|webp)|application\/pdf)$/i.test(file.type) ||
    /\.(jpe?g|png|webp|pdf)$/i.test(file.name)
  if (!ok) return 'Only JPG, PNG, WEBP or PDF allowed'
  return null
}

function docKey(d) {
  return d?.id || d?._id || ''
}

export default function CustomerForm() {
  const { code } = useParams()
  const isEdit = Boolean(code)
  const navigate = useNavigate()
  const { addToast } = useToast()

  const [form, setForm] = useState(emptyForm)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(isEdit)
  const [docRows, setDocRows] = useState([])
  const [existingDocs, setExistingDocs] = useState([])
  const [removeDocumentIds, setRemoveDocumentIds] = useState([])

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const visibleExisting = existingDocs.filter(
    (d) => !removeDocumentIds.includes(String(docKey(d)))
  )

  useEffect(() => {
    if (!isEdit) return
    if (!code || !String(code).startsWith('cus_')) {
      addToast('Invalid customer link', 'error')
      navigate('/customers', { replace: true })
      return
    }
    ;(async () => {
      setLoading(true)
      try {
        const json = await getCustomer(code)
        const c = json.data
        setForm({
          name: c.name || '',
          phone: c.phone || '',
          email: c.email || '',
          altPhone: c.altPhone || '',
          locality: c.locality || '',
          city: c.city || '',
          state: c.state || '',
          pincode: c.pincode || '',
          address: c.address || '',
          customerType: c.customerType || 'UNVERIFIED',
          status: c.status || 'ACTIVE',
          notes: c.notes || '',
        })
        setExistingDocs(Array.isArray(c.documents) ? c.documents : [])
        setRemoveDocumentIds([])
        setDocRows([])
      } catch (err) {
        addToast(err.message || 'Failed to load customer', 'error')
        navigate('/customers', { replace: true })
      } finally {
        setLoading(false)
      }
    })()
  }, [isEdit, code, addToast, navigate])

  const handleSubmit = async (ev) => {
    ev.preventDefault()
    const e = {}
    if (!form.name.trim()) e.name = 'Required'
    if (onlyDigits(form.phone, 10).length !== 10) e.phone = '10-digit phone required'
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      e.email = 'Invalid email'
    }
    if (form.altPhone.trim() && onlyDigits(form.altPhone, 10).length !== 10) {
      e.altPhone = '10-digit phone required'
    }
    if (!form.customerType) e.customerType = 'Required'
    if (form.pincode.trim() && onlyDigits(form.pincode, 6).length !== 6) {
      e.pincode = '6-digit pincode required'
    }
    for (const row of docRows) {
      if (row.file && !String(row.name || '').trim()) {
        e.documents = 'Enter a name for each document'
        break
      }
      if (String(row.name || '').trim() && !row.file) {
        e.documents = 'Choose a file for each named document'
        break
      }
      if (row.file) {
        const ferr = validateFile(row.file)
        if (ferr) {
          e.documents = ferr
          break
        }
      }
    }
    setErrors(e)
    if (Object.keys(e).length) {
      if (e.documents) addToast(e.documents, 'error')
      return
    }
    setSaving(true)
    try {
      const fd = buildCustomerFormData({
        name: form.name.trim(),
        phone: onlyDigits(form.phone, 10),
        email: form.email.trim(),
        altPhone: form.altPhone.trim() ? onlyDigits(form.altPhone, 10) : '',
        locality: form.locality.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        pincode: form.pincode.trim() ? onlyDigits(form.pincode, 6) : '',
        address: form.address.trim(),
        customerType: form.customerType,
        status: form.status,
        notes: form.notes.trim(),
        documents: docRows.filter((d) => d.file),
        removeDocumentIds,
      })
      if (isEdit) {
        const json = await updateCustomer(code, fd)
        addToast('Customer updated', 'success')
        navigate(`/customers/${json.data?.code || code}`)
      } else {
        const json = await createCustomer(fd)
        addToast('Customer created', 'success')
        navigate(`/customers/${json.data?.code}`)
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
        title={isEdit ? 'Edit Customer' : 'Add Customer'}
        subtitle="Default type is Normal. Add named PDF / image documents as needed."
        actions={
          <button type="button" className="btn btn-secondary" onClick={() => navigate(-1)}>
            <ArrowLeft size={14} /> Back
          </button>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-4 max-w-6xl mx-auto w-full" noValidate>
        <FormSection title="Contact" columns={4}>
          <FormField label="Name" required error={errors.name}>
            <input
              className="form-input"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Customer name"
              disabled={saving}
            />
          </FormField>
          <FormField label="Phone" required error={errors.phone}>
            <input
              className="form-input"
              value={form.phone}
              onChange={(e) => set('phone', onlyDigits(e.target.value, 10))}
              placeholder="10-digit mobile"
              inputMode="numeric"
              maxLength={10}
              disabled={saving}
            />
          </FormField>
          <FormField label="Alt phone" error={errors.altPhone} helper="Optional">
            <input
              className="form-input"
              value={form.altPhone}
              onChange={(e) => set('altPhone', onlyDigits(e.target.value, 10))}
              placeholder="Optional"
              inputMode="numeric"
              maxLength={10}
              disabled={saving}
            />
          </FormField>
          <FormField label="Email" error={errors.email} helper="Optional">
            <input
              type="email"
              className="form-input"
              value={form.email}
              onChange={(e) => set('email', e.target.value)}
              placeholder="optional@email.com"
              disabled={saving}
            />
          </FormField>
        </FormSection>

        <FormSection title="Profile" columns={4}>
          <FormField label="Customer type" required error={errors.customerType}>
            <select
              className="form-input"
              value={form.customerType}
              onChange={(e) => set('customerType', e.target.value)}
              disabled={saving}
            >
              {CUSTOMER_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Status">
            <select
              className="form-input"
              value={form.status}
              onChange={(e) => set('status', e.target.value)}
              disabled={saving}
            >
              {CUSTOMER_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Notes" helper="Optional" className="col-span-full">
            <textarea
              className="form-input min-h-[72px]"
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
              placeholder="Any note"
              disabled={saving}
            />
          </FormField>
        </FormSection>

        <FormSection title="Address" columns={4}>
          <FormField label="Locality" helper="Area / colony">
            <input
              className="form-input"
              value={form.locality}
              onChange={(e) => set('locality', e.target.value)}
              placeholder="Locality"
              disabled={saving}
            />
          </FormField>
          <FormField label="City">
            <input
              className="form-input"
              value={form.city}
              onChange={(e) => set('city', e.target.value)}
              placeholder="City"
              disabled={saving}
            />
          </FormField>
          <FormField label="State">
            <input
              className="form-input"
              value={form.state}
              onChange={(e) => set('state', e.target.value)}
              placeholder="State"
              disabled={saving}
            />
          </FormField>
          <FormField label="Pincode" error={errors.pincode}>
            <input
              className="form-input"
              value={form.pincode}
              onChange={(e) => set('pincode', onlyDigits(e.target.value, 6))}
              placeholder="6-digit"
              inputMode="numeric"
              maxLength={6}
              disabled={saving}
            />
          </FormField>
          <FormField label="Street / landmark" helper="Optional" className="col-span-full">
            <input
              className="form-input"
              value={form.address}
              onChange={(e) => set('address', e.target.value)}
              placeholder="Street, landmark (optional)"
              disabled={saving}
            />
          </FormField>
        </FormSection>

        <div className="card p-5">
          <div className="flex items-center justify-between mb-1 pb-3 border-b border-border">
            <div>
              <h3 className="text-[15px] font-semibold text-text">Documents</h3>
              <p className="text-[12px] text-text-secondary mt-0.5">
                JPG / PNG / PDF, max 5MB each. Add name then file.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={saving}
              onClick={() => setDocRows((prev) => [...prev, newDocRow()])}
            >
              <Plus size={14} /> Add
            </button>
          </div>

          {errors.documents ? <p className="form-error mt-3">{errors.documents}</p> : null}

          {visibleExisting.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {visibleExisting.map((d) => (
                <li
                  key={docKey(d)}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium truncate">{d.name || d.originalName || 'Document'}</p>
                    <p className="text-[11px] text-text-secondary truncate">
                      {d.originalName || d.mimeType || 'File'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {d.url ? (
                      <a href={d.url} target="_blank" rel="noreferrer" className="text-[12px] text-primary">
                        View
                      </a>
                    ) : null}
                    <button
                      type="button"
                      className="text-danger text-[12px]"
                      disabled={saving}
                      onClick={() =>
                        setRemoveDocumentIds((ids) => [...ids, String(docKey(d))])
                      }
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-4 space-y-3">
            {docRows.length === 0 && visibleExisting.length === 0 ? (
              <p className="text-[13px] text-text-secondary">No documents yet. Click Add to upload.</p>
            ) : null}
            {docRows.map((row) => (
              <div
                key={row.id}
                className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
              >
                <FormField label="Document name" required>
                  <input
                    className="form-input"
                    value={row.name}
                    onChange={(e) =>
                      setDocRows((prev) =>
                        prev.map((d) => (d.id === row.id ? { ...d, name: e.target.value } : d))
                      )
                    }
                    placeholder="e.g. Aadhaar, GST, ID proof"
                    disabled={saving}
                  />
                </FormField>
                <FormField label="File (PDF / image)" required>
                  <input
                    type="file"
                    accept={ACCEPT}
                    className="form-input py-2"
                    disabled={saving}
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null
                      if (file) {
                        const err = validateFile(file)
                        if (err) {
                          addToast(err, 'error')
                          e.target.value = ''
                          return
                        }
                      }
                      setDocRows((prev) =>
                        prev.map((d) => (d.id === row.id ? { ...d, file } : d))
                      )
                    }}
                  />
                  {row.file ? (
                    <p className="form-helper mt-1 truncate">{row.file.name}</p>
                  ) : null}
                </FormField>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-danger mb-0.5"
                  disabled={saving}
                  onClick={() => setDocRows((prev) => prev.filter((d) => d.id !== row.id))}
                  aria-label="Remove row"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => navigate(-1)}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Update customer' : 'Create customer'}
          </button>
        </div>
      </form>
    </div>
  )
}
