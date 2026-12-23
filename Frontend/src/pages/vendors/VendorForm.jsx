import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Eye, EyeOff } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormField from '../../components/ui/FormField'
import { useToast } from '../../context/ToastContext'
import { createVendor, getVendor, updateVendor } from '../../api/vendors'
import { convertDriverToVendor, getDriver } from '../../api/drivers'
import { listVendorTypes } from '../../api/vendorTypes'

const STEPS = [
  { key: 'company', label: 'Company' },
  { key: 'address', label: 'Address' },
  { key: 'bank', label: 'Bank' },
  { key: 'documents', label: 'Documents' },
  { key: 'login', label: 'Login' },
]

const MAX_DOC_BYTES = 8 * 1024 * 1024
const ALLOWED_DOC_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'application/pdf',
])

const emptyForm = {
  name: '',
  vendorType: '',
  contactPerson: '',
  ownerName: '',
  phone: '',
  alternatePhone: '',
  gstNumber: '',
  companyRegistrationNo: '',
  panNumber: '',
  aadhaarNumber: '',
  address: {
    line1: '',
    line2: '',
    city: '',
    state: '',
    pincode: '',
    country: 'India',
  },
  emergencyContact: {
    name: '',
    relationship: '',
    phone: '',
  },
  bank: {
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    ifscCode: '',
  },
  email: '',
  username: '',
  password: '',
  confirmPassword: '',
  status: 'ACTIVE',
  useGlobalShare: true,
  sharePercent: '',
}

const FILE_FIELDS = [
  { key: 'cancelledCheque', label: 'Cancelled Cheque / Bank Proof' },
  { key: 'aadhaar', label: 'Aadhaar Document' },
  { key: 'pan', label: 'PAN Document' },
  { key: 'companyRegistration', label: 'Company Registration' },
  { key: 'gstCertificate', label: 'GST Certificate' },
]

function onlyDigits(value, max) {
  return String(value || '').replace(/\D/g, '').slice(0, max)
}

function validateFile(file) {
  if (!file) return null
  if (!ALLOWED_DOC_TYPES.has(file.type)) {
    return 'Only JPG, PNG, or PDF allowed'
  }
  if (file.size > MAX_DOC_BYTES) {
    return 'Each file must be 8 MB or smaller'
  }
  return null
}

export default function VendorForm() {
  const { code, driverCode } = useParams()
  const isConvert = Boolean(driverCode)
  const isEdit = Boolean(code) && !isConvert
  const navigate = useNavigate()
  const { addToast } = useToast()

  const [step, setStep] = useState(0)
  const [form, setForm] = useState(emptyForm)
  const [vendorTypes, setVendorTypes] = useState([])
  const [files, setFiles] = useState({})
  const [otherFiles, setOtherFiles] = useState([])
  const [fileInputKeys, setFileInputKeys] = useState({})
  const [otherInputKey, setOtherInputKey] = useState(0)
  const [existingDocs, setExistingDocs] = useState([])
  const [removeDocumentIds, setRemoveDocumentIds] = useState([])
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(isEdit || isConvert)
  const [errors, setErrors] = useState({})
  const [sourceDriverLabel, setSourceDriverLabel] = useState('')

  useEffect(() => {
    listVendorTypes({ status: 'ACTIVE', limit: 100, page: 1 })
      .then((json) => setVendorTypes(Array.isArray(json.data) ? json.data : []))
      .catch(() => setVendorTypes([]))
  }, [])

  useEffect(() => {
    if (!isEdit) return undefined
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await getVendor(code)
        const v = json.data
        if (!v || cancelled) return
        setForm({
          name: v.name || '',
          vendorType: v.vendorType?.id || v.vendorType?._id || '',
          contactPerson: v.contactPerson || '',
          ownerName: v.ownerName || '',
          phone: v.phone || '',
          alternatePhone: v.alternatePhone || '',
          gstNumber: v.gstNumber || '',
          companyRegistrationNo: v.companyRegistrationNo || '',
          panNumber: v.panNumber || '',
          aadhaarNumber: v.aadhaarNumber || '',
          address: {
            line1: v.address?.line1 || '',
            line2: v.address?.line2 || '',
            city: v.address?.city || '',
            state: v.address?.state || '',
            pincode: v.address?.pincode || '',
            country: v.address?.country || 'India',
          },
          emergencyContact: {
            name: v.emergencyContact?.name || '',
            relationship: v.emergencyContact?.relationship || '',
            phone: v.emergencyContact?.phone || '',
          },
          bank: {
            accountHolderName: v.bank?.accountHolderName || '',
            bankName: v.bank?.bankName || '',
            accountNumber: v.bank?.accountNumber || '',
            ifscCode: v.bank?.ifscCode || '',
          },
          email: v.email || '',
          username: v.username || '',
          password: '',
          confirmPassword: '',
          status: v.status || 'ACTIVE',
          useGlobalShare: true,
          sharePercent: '',
        })
        setExistingDocs(Array.isArray(v.documents) ? v.documents : [])
        setRemoveDocumentIds([])
        setFiles({})
        setOtherFiles([])
      } catch (err) {
        if (!cancelled) {
          addToast(err.message || 'Failed to load vendor', 'error')
          navigate('/vendors')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [code, isEdit, addToast, navigate])

  // Prefill full stepper from driver when becoming a vendor
  useEffect(() => {
    if (!isConvert) return undefined
    if (!driverCode || !String(driverCode).startsWith('drv_')) {
      addToast('Invalid driver link', 'error')
      navigate('/drivers', { replace: true })
      return undefined
    }
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await getDriver(driverCode)
        const d = json.data
        if (!d || cancelled) return
        if (d.becameVendor || d.convertedVendor?.code) {
          addToast('Driver already became a vendor', 'error')
          navigate(d.convertedVendor?.code ? `/vendors/${d.convertedVendor.code}` : '/drivers', {
            replace: true,
          })
          return
        }
        const addr = d.address || {}
        setSourceDriverLabel(d.uniqueId ? `${d.name} (${d.uniqueId})` : d.name || '')
        setForm({
          ...emptyForm,
          name: d.name || '',
          contactPerson: d.name || '',
          ownerName: d.name || '',
          phone: d.phone || '',
          email: d.email || '',
          aadhaarNumber: d.aadhaarNumber || '',
          address: {
            line1: addr.street || '',
            line2: addr.locality || '',
            city: addr.city || '',
            state: addr.state || '',
            pincode: addr.pincode || '',
            country: 'India',
          },
        })
        // Show driver docs in Documents step (aadhaar / DL / others)
        const mapped = (Array.isArray(d.documents) ? d.documents : []).map((doc) => {
          if (doc.key === 'drivingLicence') {
            return { ...doc, key: 'other', name: doc.name || 'Driving Licence' }
          }
          return doc
        })
        setExistingDocs(mapped)
        setRemoveDocumentIds([])
        setFiles({})
        setOtherFiles([])
        setStep(0)
      } catch (err) {
        if (!cancelled) {
          addToast(err.message || 'Failed to load driver', 'error')
          navigate('/drivers', { replace: true })
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isConvert, driverCode, addToast, navigate])

  const setField = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const setNested = (group, key, value) => {
    setForm((f) => ({ ...f, [group]: { ...f[group], [key]: value } }))
    const errKey = `${group}.${key}`
    if (errors[errKey]) setErrors((e) => ({ ...e, [errKey]: undefined }))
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

  const validateStep = (index) => {
    const next = {}
    if (index === 0) {
      if (!form.name.trim()) next.name = 'Required'
      if (!form.vendorType) next.vendorType = 'Required'
      if (form.phone.length !== 10) next.phone = 'Must be 10 digits'
      if (form.alternatePhone && form.alternatePhone.length !== 10) {
        next.alternatePhone = 'Must be 10 digits'
      }
      if (form.aadhaarNumber && form.aadhaarNumber.length !== 12) {
        next.aadhaarNumber = 'Must be 12 digits'
      }
    }
    if (index === 1) {
      if (!form.address.line1.trim()) next['address.line1'] = 'Required'
      if (!form.address.city.trim()) next['address.city'] = 'Required'
      if (!form.address.state.trim()) next['address.state'] = 'Required'
      if (form.address.pincode.length !== 6) next['address.pincode'] = 'Must be 6 digits'
      if (form.emergencyContact.phone && form.emergencyContact.phone.length !== 10) {
        next['emergencyContact.phone'] = 'Must be 10 digits'
      }
    }
    if (index === 4) {
      // Login fields are all optional
      const email = form.email.trim()
      const username = form.username.trim().toLowerCase()
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        next.email = 'Enter a valid email'
      }
      if (username && !/^[a-z0-9._-]{3,40}$/.test(username)) {
        next.username = '3–40 chars: letters, numbers, . _ -'
      }
      if (form.password) {
        if (!email && !username) {
          next.email = 'Email or username required with password'
        }
        if (form.password.length < 6) next.password = 'Min 6 characters'
        if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match'
      } else if (form.confirmPassword) {
        next.confirmPassword = 'Enter password first'
      }
    }
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const goNext = () => {
    if (!validateStep(step)) {
      addToast('Please fix the highlighted fields', 'error')
      return
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1))
  }

  const goBack = () => setStep((s) => Math.max(s - 1, 0))

  const bumpFileInput = (key) => {
    setFileInputKeys((k) => ({ ...k, [key]: (k[key] || 0) + 1 }))
  }

  const onPickFile = (key, fileList) => {
    const file = fileList?.[0] || null
    if (!file) {
      setFiles((f) => {
        const next = { ...f }
        delete next[key]
        return next
      })
      return
    }
    const err = validateFile(file)
    if (err) {
      addToast(err, 'error')
      bumpFileInput(key)
      return
    }
    setFiles((f) => ({ ...f, [key]: file }))
  }

  const clearNewFile = (key) => {
    setFiles((f) => {
      const next = { ...f }
      delete next[key]
      return next
    })
    bumpFileInput(key)
  }

  const onPickOthers = (fileList) => {
    const picked = Array.from(fileList || [])
    for (const file of picked) {
      const err = validateFile(file)
      if (err) {
        addToast(err, 'error')
        setOtherInputKey((k) => k + 1)
        return
      }
    }
    setOtherFiles((prev) => [...prev, ...picked])
    setOtherInputKey((k) => k + 1)
  }

  const clearOtherFile = (index) => {
    setOtherFiles((prev) => prev.filter((_, i) => i !== index))
  }

  const clearAllOtherFiles = () => {
    setOtherFiles([])
    setOtherInputKey((k) => k + 1)
  }

  const markRemoveDoc = (docId) => {
    if (!docId) return
    setRemoveDocumentIds((ids) =>
      ids.includes(String(docId)) ? ids : [...ids, String(docId)]
    )
  }

  const handleSubmit = async () => {
    for (let i = 0; i < STEPS.length; i++) {
      if (!validateStep(i)) {
        setStep(i)
        addToast('Please fix the highlighted fields', 'error')
        return
      }
    }

    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        vendorType: form.vendorType,
        // TODO: re-enable when Contact Person / Owner Name fields are shown again
        // contactPerson: form.contactPerson.trim(),
        // ownerName: form.ownerName.trim(),
        phone: form.phone,
        alternatePhone: form.alternatePhone,
        gstNumber: form.gstNumber.trim(),
        companyRegistrationNo: form.companyRegistrationNo.trim(),
        panNumber: form.panNumber.trim(),
        aadhaarNumber: form.aadhaarNumber,
        address: {
          ...form.address,
          line1: form.address.line1.trim(),
          line2: form.address.line2.trim(),
          city: form.address.city.trim(),
          state: form.address.state.trim(),
          country: form.address.country.trim() || 'India',
        },
        emergencyContact: {
          name: form.emergencyContact.name.trim(),
          relationship: form.emergencyContact.relationship.trim(),
          phone: form.emergencyContact.phone,
        },
        bank: {
          accountHolderName: form.bank.accountHolderName.trim(),
          bankName: form.bank.bankName.trim(),
          accountNumber: form.bank.accountNumber.trim(),
          ifscCode: form.bank.ifscCode.trim(),
        },
        email: form.email.trim(),
        username: form.username.trim().toLowerCase(),
        password: form.password,
        status: form.status,
        useGlobalShare: true,
        sharePercent: '',
        files,
        otherFiles,
        removeDocumentIds,
      }

      if (isConvert) {
        const json = await convertDriverToVendor(driverCode, payload)
        addToast('Driver converted to vendor', 'success')
        const nextCode = json.data?.code
        navigate(nextCode ? `/vendors/${nextCode}` : '/vendors')
      } else if (isEdit) {
        await updateVendor(code, payload)
        addToast('Vendor updated', 'success')
        navigate(`/vendors/${code}`)
      } else {
        const json = await createVendor(payload)
        addToast('Vendor registered', 'success')
        const nextCode = json.data?.code
        navigate(nextCode ? `/vendors/${nextCode}` : '/vendors')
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
        title={
          isConvert ? 'Become Vendor' : isEdit ? 'Edit Vendor' : 'Register Vendor'
        }
        subtitle={
          isConvert
            ? `Convert driver${sourceDriverLabel ? ` — ${sourceDriverLabel}` : ''} using the full vendor stepper (company, address, bank, documents, login).`
            : 'Multi-step vendor registration'
        }
        actions={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate(isConvert ? `/drivers/${driverCode}` : '/vendors')}
          >
            <ArrowLeft size={14} /> Back
          </button>
        }
      />

      <div className="card p-4 sm:p-5 mb-4">
        <div className="flex flex-wrap gap-2">
          {STEPS.map((s, i) => (
            <button
              key={s.key}
              type="button"
              onClick={() => {
                if (i <= step || isEdit) setStep(i)
              }}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
                i === step
                  ? 'bg-primary text-white border-primary'
                  : i < step
                    ? 'bg-primary-light text-primary border-primary/30'
                    : 'bg-white text-text-secondary border-border'
              }`}
            >
              {i + 1}. {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card p-5 sm:p-6 max-w-5xl mx-auto w-full">
        {step === 0 && (
          <div>
            <h2 className="text-[18px] font-semibold text-text mb-5">Company details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Company / Vendor Name" required error={errors.name}>
                <input
                  className="form-input"
                  value={form.name}
                  onChange={(e) => setField('name', e.target.value)}
                />
              </FormField>
              <FormField label="Vendor Type" required error={errors.vendorType}>
                <select
                  className="form-input"
                  value={form.vendorType}
                  onChange={(e) => setField('vendorType', e.target.value)}
                >
                  <option value="">Select type</option>
                  {vendorTypes.map((t) => (
                    <option key={t._id || t.id} value={t._id || t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </FormField>
              {/* TODO: re-enable Contact Person / Owner Name when needed
              <FormField label="Contact Person Name">
                <input
                  className="form-input"
                  value={form.contactPerson}
                  onChange={(e) => setField('contactPerson', e.target.value)}
                />
              </FormField>
              <FormField label="Owner Name">
                <input
                  className="form-input"
                  value={form.ownerName}
                  onChange={(e) => setField('ownerName', e.target.value)}
                />
              </FormField>
              */}
              <FormField label="Mobile Number" required error={errors.phone}>
                <input
                  className="form-input"
                  inputMode="numeric"
                  maxLength={10}
                  value={form.phone}
                  onChange={(e) => setField('phone', onlyDigits(e.target.value, 10))}
                  placeholder="10 digits"
                />
              </FormField>
              <FormField label="Alternate Number (optional)" error={errors.alternatePhone}>
                <input
                  className="form-input"
                  inputMode="numeric"
                  maxLength={10}
                  value={form.alternatePhone}
                  onChange={(e) => setField('alternatePhone', onlyDigits(e.target.value, 10))}
                  placeholder="10 digits"
                />
              </FormField>
              <FormField label="GST Number (optional)">
                <input
                  className="form-input"
                  value={form.gstNumber}
                  onChange={(e) => setField('gstNumber', e.target.value.toUpperCase())}
                />
              </FormField>
              <FormField label="Company Registration No. (optional)">
                <input
                  className="form-input"
                  value={form.companyRegistrationNo}
                  onChange={(e) => setField('companyRegistrationNo', e.target.value)}
                />
              </FormField>
              <FormField label="PAN Number (optional)">
                <input
                  className="form-input"
                  value={form.panNumber}
                  maxLength={10}
                  onChange={(e) => setField('panNumber', e.target.value.toUpperCase())}
                />
              </FormField>
              <FormField label="Aadhaar Number (optional)" error={errors.aadhaarNumber}>
                <input
                  className="form-input"
                  inputMode="numeric"
                  maxLength={12}
                  value={form.aadhaarNumber}
                  onChange={(e) => setField('aadhaarNumber', onlyDigits(e.target.value, 12))}
                  placeholder="12 digits"
                />
              </FormField>
            </div>
          </div>
        )}

        {step === 1 && (
          <div>
            <h2 className="text-[18px] font-semibold text-text mb-5">Address</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Address Line 1" required error={errors['address.line1']} className="sm:col-span-2">
                <input
                  className="form-input"
                  value={form.address.line1}
                  onChange={(e) => setNested('address', 'line1', e.target.value)}
                />
              </FormField>
              <FormField label="Address Line 2 (optional)" className="sm:col-span-2">
                <input
                  className="form-input"
                  value={form.address.line2}
                  onChange={(e) => setNested('address', 'line2', e.target.value)}
                />
              </FormField>
              <FormField label="City" required error={errors['address.city']}>
                <input
                  className="form-input"
                  value={form.address.city}
                  onChange={(e) => setNested('address', 'city', e.target.value)}
                />
              </FormField>
              <FormField label="State" required error={errors['address.state']}>
                <input
                  className="form-input"
                  value={form.address.state}
                  onChange={(e) => setNested('address', 'state', e.target.value)}
                />
              </FormField>
              <FormField label="PIN Code" required error={errors['address.pincode']}>
                <input
                  className="form-input"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.address.pincode}
                  onChange={(e) => setNested('address', 'pincode', onlyDigits(e.target.value, 6))}
                  placeholder="6 digits"
                />
              </FormField>
              <FormField label="Country (optional)">
                <input
                  className="form-input"
                  value={form.address.country}
                  onChange={(e) => setNested('address', 'country', e.target.value)}
                />
              </FormField>
              <FormField label="Emergency Contact Name (optional)">
                <input
                  className="form-input"
                  value={form.emergencyContact.name}
                  onChange={(e) => setNested('emergencyContact', 'name', e.target.value)}
                />
              </FormField>
              <FormField label="Relationship (optional)">
                <input
                  className="form-input"
                  value={form.emergencyContact.relationship}
                  onChange={(e) => setNested('emergencyContact', 'relationship', e.target.value)}
                />
              </FormField>
              <FormField label="Emergency Number (optional)" error={errors['emergencyContact.phone']}>
                <input
                  className="form-input"
                  inputMode="numeric"
                  maxLength={10}
                  value={form.emergencyContact.phone}
                  onChange={(e) =>
                    setNested('emergencyContact', 'phone', onlyDigits(e.target.value, 10))
                  }
                  placeholder="10 digits"
                />
              </FormField>
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <h2 className="text-[18px] font-semibold text-text mb-1">Bank details</h2>
            <p className="text-[12px] text-text-secondary mb-5">
              Optional. You can skip this step and continue.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Account Holder Name (optional)">
                <input
                  className="form-input"
                  value={form.bank.accountHolderName}
                  onChange={(e) => setNested('bank', 'accountHolderName', e.target.value)}
                />
              </FormField>
              <FormField label="Bank Name (optional)">
                <input
                  className="form-input"
                  value={form.bank.bankName}
                  onChange={(e) => setNested('bank', 'bankName', e.target.value)}
                />
              </FormField>
              <FormField label="Account Number (optional)">
                <input
                  className="form-input"
                  value={form.bank.accountNumber}
                  onChange={(e) => setNested('bank', 'accountNumber', e.target.value)}
                />
              </FormField>
              <FormField label="IFSC Code (optional)">
                <input
                  className="form-input"
                  value={form.bank.ifscCode}
                  onChange={(e) => setNested('bank', 'ifscCode', e.target.value.toUpperCase())}
                />
              </FormField>
            </div>
          </div>
        )}

        {step === 3 && (
          <div>
            <h2 className="text-[18px] font-semibold text-text mb-1">Documents</h2>
            <p className="text-[12px] text-text-secondary mb-5">
              All optional. JPG / PNG / PDF, max 8MB. You can skip and upload later from edit.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {FILE_FIELDS.map((field) => (
                <FormField key={field.key} label={`${field.label} (optional)`}>
                  <input
                    key={`${field.key}-${fileInputKeys[field.key] || 0}`}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.avif,.pdf,image/jpeg,image/png,image/webp,image/avif,application/pdf"
                    className="form-input py-2"
                    onChange={(e) => onPickFile(field.key, e.target.files)}
                  />
                  {files[field.key] ? (
                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-border bg-surface-muted px-2.5 py-1.5">
                      <p className="text-[12px] text-text truncate" title={files[field.key].name}>
                        New: {files[field.key].name}
                      </p>
                      <button
                        type="button"
                        className="text-[12px] font-medium text-danger shrink-0"
                        onClick={() => clearNewFile(field.key)}
                      >
                        Remove
                      </button>
                    </div>
                  ) : existingByKey[field.key] ? (
                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-border bg-surface-muted px-2.5 py-1.5">
                      <a
                        href={existingByKey[field.key].url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[12px] text-primary hover:underline truncate"
                      >
                        {existingByKey[field.key].originalName ||
                          existingByKey[field.key].name ||
                          'Current file'}
                      </a>
                      <button
                        type="button"
                        className="text-[12px] font-medium text-danger shrink-0"
                        onClick={() => markRemoveDoc(docKey(existingByKey[field.key]))}
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}
                </FormField>
              ))}
              <FormField label="Other Documents (optional)" className="sm:col-span-2">
                <input
                  key={`others-${otherInputKey}`}
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.webp,.avif,.pdf,image/jpeg,image/png,image/webp,image/avif,application/pdf"
                  className="form-input py-2"
                  onChange={(e) => onPickOthers(e.target.files)}
                />
                {otherFiles.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {otherFiles.map((file, index) => (
                      <li
                        key={`${file.name}-${file.size}-${index}`}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-muted px-2.5 py-1.5"
                      >
                        <p className="text-[12px] text-text truncate" title={file.name}>
                          New: {file.name}
                        </p>
                        <button
                          type="button"
                          className="text-[12px] font-medium text-danger shrink-0"
                          onClick={() => clearOtherFile(index)}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                    {otherFiles.length > 1 ? (
                      <li>
                        <button
                          type="button"
                          className="text-[11px] text-text-secondary hover:text-danger"
                          onClick={clearAllOtherFiles}
                        >
                          Remove all new files
                        </button>
                      </li>
                    ) : null}
                  </ul>
                )}
                {existingOthers.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {existingOthers.map((d) => (
                      <li
                        key={docKey(d)}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-muted px-2.5 py-1.5"
                      >
                        <a
                          href={d.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[12px] text-primary hover:underline truncate"
                        >
                          {d.name || d.originalName || 'Document'}
                        </a>
                        <button
                          type="button"
                          className="text-[12px] font-medium text-danger shrink-0"
                          onClick={() => markRemoveDoc(docKey(d))}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </FormField>
            </div>
          </div>
        )}

        {step === 4 && (
          <div>
            <h2 className="text-[18px] font-semibold text-text mb-1">Login account</h2>
            <p className="text-[12px] text-text-secondary mb-5">
              All optional. You can skip email, username, and password now and add them later from edit.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Email" error={errors.email}>
                <input
                  type="email"
                  className="form-input"
                  value={form.email}
                  onChange={(e) => setField('email', e.target.value)}
                  placeholder="e.g. vendor@example.com"
                  autoComplete="email"
                />
              </FormField>
              <FormField label="Username" error={errors.username}>
                <input
                  type="text"
                  className="form-input"
                  value={form.username}
                  onChange={(e) => setField('username', e.target.value)}
                  placeholder="e.g. shatabadi.travels"
                  autoComplete="username"
                />
              </FormField>
              <FormField
                label={isEdit ? 'Password (leave blank to keep)' : 'Password (optional)'}
                error={errors.password}
              >
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    className="form-input pr-10"
                    value={form.password}
                    onChange={(e) => setField('password', e.target.value)}
                    placeholder="Min 6 characters"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary"
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </FormField>
              <FormField label="Confirm Password (optional)" error={errors.confirmPassword}>
                <div className="relative">
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    className="form-input pr-10"
                    value={form.confirmPassword}
                    onChange={(e) => setField('confirmPassword', e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary"
                    onClick={() => setShowConfirm((v) => !v)}
                  >
                    {showConfirm ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </FormField>
              {isEdit && (
                <FormField label="Status">
                  <select
                    className="form-input"
                    value={form.status}
                    onChange={(e) => setField('status', e.target.value)}
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="INACTIVE">Inactive</option>
                  </select>
                </FormField>
              )}
            </div>
          </div>
        )}

        <div className="flex justify-between gap-2 pt-6 mt-2 border-t border-border">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => (step === 0 ? navigate('/vendors') : goBack())}
            disabled={saving}
          >
            {step === 0 ? 'Cancel' : 'Back'}
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn btn-primary" onClick={goNext}>
              Continue
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSubmit}>
              {saving
                ? 'Saving…'
                : isConvert
                  ? 'Convert to vendor'
                  : isEdit
                    ? 'Update vendor'
                    : 'Register vendor'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
