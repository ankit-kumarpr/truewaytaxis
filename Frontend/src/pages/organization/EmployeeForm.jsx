import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormField from '../../components/ui/FormField'
import { useToast } from '../../context/ToastContext'
import { createStaff, updateStaff, getStaff, buildStaffFormData } from '../../api/staff'
import { listDepartments } from '../../api/departments'
import { listDesignationsByDepartment } from '../../api/designations'

const MAX_DOC_BYTES = 2 * 1024 * 1024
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
  password: '',
  status: 'ACTIVE',
  department: '',
  designation: '',
  address: {
    street: '',
    locality: '',
    city: '',
    state: '',
    pincode: '',
  },
}

function newDocRow() {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: '', file: null }
}

export default function EmployeeForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const { addToast } = useToast()

  const [form, setForm] = useState(emptyForm)
  const [documents, setDocuments] = useState([newDocRow()])
  const [existingDocs, setExistingDocs] = useState([])
  const [removeDocumentIds, setRemoveDocumentIds] = useState([])
  const [departments, setDepartments] = useState([])
  const [designations, setDesignations] = useState([])
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(isEdit)
  const [errors, setErrors] = useState({})

  useEffect(() => {
    listDepartments({ limit: 100 })
      .then((json) => setDepartments(Array.isArray(json.data) ? json.data : []))
      .catch(() => setDepartments([]))
  }, [])

  useEffect(() => {
    if (!isEdit) return undefined
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await getStaff(id)
        const emp = json.data
        if (!emp || cancelled) return
        setForm({
          name: emp.name || '',
          email: emp.email || '',
          phone: emp.phone || '',
          password: '',
          status: emp.status || 'ACTIVE',
          department:
            (typeof emp.department === 'string'
              ? emp.department
              : emp.department?._id || emp.department?.id) || '',
          designation:
            (typeof emp.designation === 'string'
              ? emp.designation
              : emp.designation?._id || emp.designation?.id) || '',
          address: {
            street: emp.address?.street || '',
            locality: emp.address?.locality || '',
            city: emp.address?.city || '',
            state: emp.address?.state || '',
            pincode: emp.address?.pincode || '',
          },
        })
        setExistingDocs(Array.isArray(emp.documents) ? emp.documents : [])
        setDocuments([newDocRow()])
        setRemoveDocumentIds([])
      } catch (err) {
        if (!cancelled) {
          addToast(err.message || 'Failed to load employee', 'error')
          navigate('/employees')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [id, isEdit, addToast, navigate])

  useEffect(() => {
    if (!form.department) {
      setDesignations([])
      return
    }
    listDesignationsByDepartment(form.department)
      .then((json) => setDesignations(Array.isArray(json.data) ? json.data : []))
      .catch(() => setDesignations([]))
  }, [form.department])

  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const setAddress = (key, value) => {
    setForm((f) => ({ ...f, address: { ...f.address, [key]: value } }))
    if (errors[`address.${key}`]) {
      setErrors((e) => ({ ...e, [`address.${key}`]: undefined }))
    }
  }

  const addDocumentRow = () => setDocuments((prev) => [...prev, newDocRow()])

  const removeDocumentRow = (rowId) => {
    setDocuments((prev) => (prev.length <= 1 ? [newDocRow()] : prev.filter((d) => d.id !== rowId)))
  }

  const updateDocument = (rowId, patch) => {
    setDocuments((prev) => prev.map((d) => (d.id === rowId ? { ...d, ...patch } : d)))
  }

  const onPickFile = (rowId, file) => {
    if (!file) {
      updateDocument(rowId, { file: null })
      return
    }
    if (!ALLOWED_DOC_TYPES.has(file.type)) {
      addToast('Only JPG, PNG, WEBP, AVIF or PDF allowed', 'error')
      return
    }
    if (file.size > MAX_DOC_BYTES) {
      addToast('Each file must be 2 MB or smaller', 'error')
      return
    }
    updateDocument(rowId, { file })
  }

  const markExistingDocRemoved = (docId) => {
    setRemoveDocumentIds((prev) => [...prev, String(docId)])
    setExistingDocs((prev) => prev.filter((d) => String(d._id) !== String(docId)))
  }

  const onlyDigits = (value, max) => String(value || '').replace(/\D/g, '').slice(0, max)

  const validate = () => {
    const next = {}
    if (!form.name.trim()) next.name = 'Required'
    if (!form.phone.trim()) next.phone = 'Required'
    else if (!/^\d{10}$/.test(form.phone.trim())) next.phone = 'Must be exactly 10 digits'
    if (!isEdit) {
      if (!form.email.trim()) next.email = 'Required'
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = 'Invalid email'
      if (!form.password) next.password = 'Required'
      else if (form.password.length < 8) next.password = 'Min 8 characters'
      else if (!/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) {
        next.password = 'Need a letter and a number'
      }
    } else if (form.password) {
      if (form.password.length < 8) next.password = 'Min 8 characters'
      else if (!/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) {
        next.password = 'Need a letter and a number'
      }
    }
    if (!form.designation) next.designation = 'Required'

    const a = form.address
    if (!a.street.trim()) next['address.street'] = 'Required'
    if (!a.locality.trim()) next['address.locality'] = 'Required'
    if (!a.city.trim()) next['address.city'] = 'Required'
    if (!a.state.trim()) next['address.state'] = 'Required'
    if (!a.pincode.trim()) next['address.pincode'] = 'Required'
    else if (!/^\d{6}$/.test(a.pincode.trim())) next['address.pincode'] = 'Must be 6 digits'

    setErrors(next)
    return Object.keys(next).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) {
      addToast('Please fill all required fields', 'error')
      return
    }

    const docsToUpload = documents.filter((d) => d.file)
    for (const d of docsToUpload) {
      if (!String(d.name || '').trim()) {
        addToast('Enter a document name for each selected file', 'error')
        return
      }
    }

    setSaving(true)
    try {
      const payload = buildStaffFormData({
        name: form.name.trim(),
        email: isEdit ? undefined : form.email.trim(),
        phone: form.phone.trim(),
        password: form.password || undefined,
        status: form.status || undefined,
        department: form.department || undefined,
        designation: form.designation || undefined,
        address: {
          street: form.address.street.trim(),
          locality: form.address.locality.trim(),
          city: form.address.city.trim(),
          state: form.address.state.trim(),
          pincode: form.address.pincode.trim(),
        },
        documents: docsToUpload,
        removeDocumentIds: isEdit ? removeDocumentIds : undefined,
      })

      if (isEdit) {
        await updateStaff(id, payload)
        addToast('Employee updated', 'success')
        navigate(`/employees/${id}`)
      } else {
        await createStaff(payload)
        addToast('Employee registered successfully', 'success')
        navigate('/employees')
      }
    } catch (err) {
      addToast(err.message || (isEdit ? 'Update failed' : 'Registration failed'), 'error')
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
        title={isEdit ? 'Edit Employee' : 'Register Employee'}
        subtitle={
          isEdit
            ? 'Update staff details, role and documents.'
            : 'Create a staff account with role, address and documents.'
        }
        actions={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate(isEdit ? `/employees/${id}` : '/employees')}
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
            <FormField label="Full name" required error={errors.name}>
              <input
                className={`form-input ${errors.name ? 'border-danger' : ''}`}
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="Employee full name"
              />
            </FormField>
            <FormField label="Phone" required error={errors.phone}>
              <input
                className={`form-input ${errors.phone ? 'border-danger' : ''}`}
                inputMode="numeric"
                maxLength={10}
                value={form.phone}
                onChange={(e) => set('phone', onlyDigits(e.target.value, 10))}
                placeholder="10-digit mobile"
              />
            </FormField>
            <FormField label="Email" required={!isEdit} error={errors.email}>
              <input
                type="email"
                className={`form-input ${errors.email ? 'border-danger' : ''} ${isEdit ? 'bg-surface-muted' : ''}`}
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                placeholder="name@company.com"
                disabled={isEdit}
              />
            </FormField>
            <FormField
              label={isEdit ? 'New password' : 'Password'}
              required={!isEdit}
              error={errors.password}
              helper={isEdit ? 'Leave blank to keep current password' : 'Min 6 characters'}
            >
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  className={`form-input pr-10 ${errors.password ? 'border-danger' : ''}`}
                  value={form.password}
                  onChange={(e) => set('password', e.target.value)}
                  placeholder={isEdit ? 'Optional' : 'Create a password'}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </FormField>
            <FormField label="Department">
              <select
                className="form-input"
                value={form.department}
                onChange={(e) =>
                  setForm((f) => ({ ...f, department: e.target.value, designation: '' }))
                }
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d._id || d.id} value={d._id || d.id}>{d.name}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Designation" required error={errors.designation}>
              <select
                className="form-input disabled:opacity-60"
                value={form.designation}
                onChange={(e) => set('designation', e.target.value)}
                disabled={!form.department}
              >
                <option value="">Select designation</option>
                {designations.map((d) => (
                  <option key={d._id || d.id} value={d._id || d.id}>{d.name}</option>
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
                  <option value="BLOCKED">Blocked</option>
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
            <FormField label="Street / house" required error={errors['address.street']}>
              <input
                className={`form-input ${errors['address.street'] ? 'border-danger' : ''}`}
                value={form.address.street}
                onChange={(e) => setAddress('street', e.target.value)}
                placeholder="House / street"
              />
            </FormField>
            <FormField label="Locality" required error={errors['address.locality']}>
              <input
                className={`form-input ${errors['address.locality'] ? 'border-danger' : ''}`}
                value={form.address.locality}
                onChange={(e) => setAddress('locality', e.target.value)}
                placeholder="Area / locality"
              />
            </FormField>
            <FormField label="City" required error={errors['address.city']}>
              <input
                className={`form-input ${errors['address.city'] ? 'border-danger' : ''}`}
                value={form.address.city}
                onChange={(e) => setAddress('city', e.target.value)}
                placeholder="City"
              />
            </FormField>
            <FormField label="State" required error={errors['address.state']}>
              <input
                className={`form-input ${errors['address.state'] ? 'border-danger' : ''}`}
                value={form.address.state}
                onChange={(e) => setAddress('state', e.target.value)}
                placeholder="State"
              />
            </FormField>
            <FormField label="Pincode" required error={errors['address.pincode']}>
              <input
                className={`form-input ${errors['address.pincode'] ? 'border-danger' : ''}`}
                inputMode="numeric"
                maxLength={6}
                value={form.address.pincode}
                onChange={(e) => setAddress('pincode', onlyDigits(e.target.value, 6))}
                placeholder="6-digit pincode"
              />
            </FormField>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-border">
            <div>
              <h3 className="text-[15px] font-semibold text-text">Documents</h3>
              <p className="text-[12px] text-text-secondary mt-0.5">
                Image or PDF — max 2MB each
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={addDocumentRow}>
              <Plus size={14} /> Add
            </button>
          </div>

          {isEdit && existingDocs.length > 0 && (
            <div className="mb-4 space-y-2">
              <p className="text-[12px] font-medium text-text-secondary">Current files</p>
              {existingDocs.map((doc) => (
                <div
                  key={doc._id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium truncate">{doc.name}</p>
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-primary hover:underline truncate block"
                    >
                      View file
                    </a>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm px-2 text-danger"
                    onClick={() => markExistingDocRemoved(doc._id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-end"
              >
                <FormField label="Document name">
                  <input
                    className="form-input"
                    value={doc.name}
                    onChange={(e) => updateDocument(doc.id, { name: e.target.value })}
                    placeholder="e.g. Aadhaar"
                  />
                </FormField>
                <FormField label="File">
                  <input
                    type="file"
                    className="form-input"
                    accept=".jpg,.jpeg,.png,.webp,.avif,.pdf,image/*,application/pdf"
                    onChange={(e) => onPickFile(doc.id, e.target.files?.[0] || null)}
                  />
                </FormField>
                <FormField label="&nbsp;">
                  <button
                    type="button"
                    className="btn btn-secondary w-full text-danger hover:bg-danger-bg"
                    onClick={() => removeDocumentRow(doc.id)}
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                </FormField>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={saving}
            onClick={() => navigate(isEdit ? `/employees/${id}` : '/employees')}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? (isEdit ? 'Saving…' : 'Creating…') : isEdit ? 'Save changes' : 'Create employee'}
          </button>
        </div>
      </form>
    </div>
  )
}
