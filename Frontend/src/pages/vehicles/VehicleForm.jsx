import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ImagePlus, Loader2, RefreshCw, Search, X } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormSection from '../../components/ui/FormSection'
import FormField from '../../components/ui/FormField'
import { useToast } from '../../context/ToastContext'
import { listCarCategories } from '../../api/carCategories'
import { listVendors } from '../../api/vendors'
import { listDrivers } from '../../api/drivers'
import {
  buildVehicleFormData,
  createVehicle,
  getVehicle,
  lookupVehicleRc,
  updateVehicle,
} from '../../api/vehicles'

const normalizeNumber = (v) =>
  String(v || '')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')

export default function VehicleForm() {
  const { code } = useParams()
  const isEdit = Boolean(code)
  const navigate = useNavigate()
  const { addToast } = useToast()

  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [categories, setCategories] = useState([])
  const [vendors, setVendors] = useState([])
  const [drivers, setDrivers] = useState([])

  const [vehicleNumber, setVehicleNumber] = useState('')
  const [category, setCategory] = useState('')
  const [vendor, setVendor] = useState('')
  const [driver, setDriver] = useState('')
  const [status, setStatus] = useState('ACTIVE')

  const [rcData, setRcData] = useState(null)
  const [rcDisplayRows, setRcDisplayRows] = useState([])
  const [rcFetchedAt, setRcFetchedAt] = useState('')
  const [rcSummary, setRcSummary] = useState(null)

  const [existingImages, setExistingImages] = useState([])
  const [removeImageIds, setRemoveImageIds] = useState([])
  const [newImages, setNewImages] = useState([])
  const [previews, setPreviews] = useState([])

  const [errors, setErrors] = useState({})
  const lastLookupRef = useRef('')
  const fileInputRef = useRef(null)

  useEffect(() => {
    listCarCategories({ limit: 100, page: 1, status: 'ACTIVE' })
      .then((json) => setCategories(Array.isArray(json.data) ? json.data : []))
      .catch(() => setCategories([]))
    listVendors({ limit: 100, page: 1, status: 'ACTIVE' })
      .then((json) => setVendors(Array.isArray(json.data) ? json.data : []))
      .catch(() => setVendors([]))
    listDrivers({ limit: 100, page: 1, status: 'ACTIVE' })
      .then((json) => setDrivers(Array.isArray(json.data) ? json.data : []))
      .catch(() => setDrivers([]))
  }, [])

  /** Vendor selected → that vendor's drivers only. Other (blank) → unassigned drivers only. */
  const filteredDrivers = useMemo(() => {
    if (vendor) {
      return drivers.filter((d) => d.vendor?.code === vendor)
    }
    return drivers.filter((d) => !d.vendor?.code)
  }, [drivers, vendor])

  const onVendorChange = (next) => {
    setVendor(next)
    setDriver('')
  }

  useEffect(() => {
    if (!isEdit) return
    if (!code || !String(code).startsWith('veh_')) {
      addToast('Invalid vehicle link', 'error')
      navigate('/vehicles', { replace: true })
      return
    }
    ;(async () => {
      setLoading(true)
      try {
        const json = await getVehicle(code)
        const v = json.data
        setVehicleNumber(v.vehicleNumber || '')
        setCategory(v.category?.id || '')
        // Prefer vehicle vendor; else driver's vendor so edit still shows the selected driver
        setVendor(v.vendor?.code || v.driver?.vendorCode || '')
        setDriver(v.driver?.code || '')
        setStatus(v.status || 'ACTIVE')
        setRcData(v.rcData || null)
        setRcDisplayRows(Array.isArray(v.rcDisplayRows) ? v.rcDisplayRows : [])
        setRcFetchedAt(v.rcFetchedAt || '')
        setRcSummary({
          ownerName: v.ownerName,
          makerModel: v.makerModel,
          manufacturer: v.manufacturer,
          fuelType: v.fuelType,
          vehicleClass: v.vehicleClass,
          color: v.color,
          registrationDate: v.registrationDate,
          insuranceValidity: v.insuranceValidity,
          fitnessUpto: v.fitnessUpto,
        })
        setExistingImages(Array.isArray(v.images) ? v.images : [])
        lastLookupRef.current = normalizeNumber(v.vehicleNumber)
      } catch (err) {
        addToast(err.message || 'Failed to load vehicle', 'error')
        navigate('/vehicles', { replace: true })
      } finally {
        setLoading(false)
      }
    })()
  }, [isEdit, code, addToast, navigate])

  useEffect(() => {
    const urls = newImages.map((f) => URL.createObjectURL(f))
    setPreviews(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [newImages])

  const visibleExisting = existingImages.filter((img) => !removeImageIds.includes(img.id))
  const totalImages = visibleExisting.length + newImages.length

  const applyLookup = (data) => {
    setRcData(data.fields || null)
    setRcDisplayRows(Array.isArray(data.displayRows) ? data.displayRows : [])
    setRcFetchedAt(data.fetchedAt || new Date().toISOString())
    setRcSummary(data.summary || null)
    if (data.vehicleNumber) setVehicleNumber(data.vehicleNumber)
    lastLookupRef.current = normalizeNumber(data.vehicleNumber || vehicleNumber)
  }

  const runLookup = useCallback(
    async (force = false) => {
      const num = normalizeNumber(vehicleNumber)
      if (!num || num.length < 5) {
        addToast('Enter a valid vehicle number first', 'error')
        return
      }
      if (!force && lastLookupRef.current === num && rcData) return

      setLookingUp(true)
      try {
        const json = await lookupVehicleRc(num)
        applyLookup(json.data || {})
        addToast('RC details fetched', 'success')
      } catch (err) {
        addToast(err.message || 'RC lookup failed', 'error')
      } finally {
        setLookingUp(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vehicleNumber, rcData, addToast]
  )

  const onNumberBlur = () => {
    const num = normalizeNumber(vehicleNumber)
    setVehicleNumber(num)
    if (num.length >= 5 && lastLookupRef.current !== num) {
      runLookup(true)
    }
  }

  const onPickImages = (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    const room = Math.max(0, 5 - totalImages)
    if (room <= 0) {
      addToast('Maximum 5 images allowed', 'error')
      return
    }
    const take = files.slice(0, room)
    if (files.length > room) {
      addToast(`Only ${room} more image(s) allowed`, 'error')
    }
    setNewImages((prev) => [...prev, ...take])
  }

  const validate = () => {
    const e = {}
    if (!normalizeNumber(vehicleNumber)) e.vehicleNumber = 'Required'
    if (!category) e.category = 'Select a category'
    setErrors(e)
    return !Object.keys(e).length
  }

  const handleSubmit = async (ev) => {
    ev.preventDefault()
    if (!validate()) return
    setSaving(true)
    try {
      const payload = {
        vehicleNumber: normalizeNumber(vehicleNumber),
        category,
        vendor: vendor || '',
        driver: driver || '',
        status,
        rcData: rcData || undefined,
        rcDisplayRows: rcDisplayRows.length ? rcDisplayRows : undefined,
        rcFetchedAt: rcFetchedAt || undefined,
        images: newImages,
        removeImageIds,
      }
      const body = buildVehicleFormData(payload)
      if (isEdit) {
        const json = await updateVehicle(code, body)
        addToast('Vehicle updated', 'success')
        navigate(`/vehicles/${json.data?.code || code}`)
      } else {
        const json = await createVehicle(body)
        addToast('Vehicle created', 'success')
        navigate(`/vehicles/${json.data?.code}`)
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
        title={isEdit ? 'Edit Vehicle' : 'Add Vehicle'}
        subtitle="Enter vehicle number to autofill RC details from RegCheck."
        actions={
          <button type="button" className="btn btn-secondary" onClick={() => navigate(-1)}>
            <ArrowLeft size={14} /> Back
          </button>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-4 max-w-4xl" noValidate>
        <FormSection title="Vehicle">
          <FormField label="Vehicle number" required error={errors.vehicleNumber} className="sm:col-span-2">
            <div className="flex gap-2">
              <input
                className="form-input uppercase tracking-wide flex-1"
                value={vehicleNumber}
                onChange={(e) =>
                  setVehicleNumber(
                    e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9\s]/g, '')
                  )
                }
                onBlur={onNumberBlur}
                placeholder="e.g. UK07AB1234"
                disabled={lookingUp || saving}
              />
              <button
                type="button"
                className="btn btn-secondary shrink-0"
                disabled={lookingUp || saving}
                onClick={() => runLookup(true)}
                title="Fetch RC details"
              >
                {lookingUp ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                {lookingUp ? 'Fetching…' : 'Fetch RC'}
              </button>
            </div>
          </FormField>

          <FormField label="Vehicle type (category)" required error={errors.category}>
            <select
              className="form-input"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={saving}
            >
              <option value="">Select category</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
            {!categories.length && (
              <p className="text-[11px] text-text-secondary mt-1">
                No categories yet.{' '}
                <Link to="/car-categories" className="text-primary">
                  Add one
                </Link>
              </p>
            )}
          </FormField>

          <FormField label="Status">
            <select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)} disabled={saving}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </FormField>

          <FormField
            label="Vendor"
            helper="Pick a vendor for their drivers, or Other for drivers not under any vendor"
          >
            <select
              className="form-input"
              value={vendor}
              onChange={(e) => onVendorChange(e.target.value)}
              disabled={saving}
            >
              <option value="">Other</option>
              {vendors.map((v) => (
                <option key={v.code} value={v.code}>
                  {v.name}
                  {v.uniqueId ? ` (${v.uniqueId})` : ''}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            label="Driver"
            helper={
              vendor
                ? 'Showing drivers of the selected vendor'
                : 'Showing drivers not assigned to any vendor'
            }
          >
            <select
              className="form-input"
              value={driver}
              onChange={(e) => setDriver(e.target.value)}
              disabled={saving}
            >
              <option value="">No driver</option>
              {filteredDrivers.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.name}
                  {d.uniqueId ? ` · ${d.uniqueId}` : ''}
                  {d.phone ? ` · ${d.phone}` : ''}
                </option>
              ))}
            </select>
            {!filteredDrivers.length && (
              <p className="text-[11px] text-text-secondary mt-1">
                {vendor ? 'No drivers under this vendor.' : 'No unassigned drivers in Other.'}
              </p>
            )}
          </FormField>
        </FormSection>

        <FormSection title="RC details">
          <div className="sm:col-span-2">
            {!rcDisplayRows.length && !lookingUp && (
              <p className="text-[13px] text-text-secondary">
                Enter a vehicle number and blur the field (or click Fetch RC) to load details.
              </p>
            )}
            {lookingUp && (
              <p className="text-[13px] text-text-secondary flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Looking up on RegCheck…
              </p>
            )}
            {rcSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                {[
                  ['Owner', rcSummary.ownerName],
                  ['Model', rcSummary.makerModel],
                  ['Maker', rcSummary.manufacturer],
                  ['Fuel', rcSummary.fuelType],
                  ['Class', rcSummary.vehicleClass],
                  ['Color', rcSummary.color],
                  ['Reg. date', rcSummary.registrationDate],
                  ['Insurance', rcSummary.insuranceValidity],
                  ['Fitness', rcSummary.fitnessUpto],
                ]
                  .filter(([, v]) => v)
                  .map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-border bg-surface-muted px-3 py-2.5">
                      <p className="text-[11px] text-text-secondary mb-0.5">{label}</p>
                      <p className="text-[13px] font-medium break-words">{value}</p>
                    </div>
                  ))}
              </div>
            )}
            {rcDisplayRows.length > 0 && (
              <details className="rounded-lg border border-border">
                <summary className="cursor-pointer px-3 py-2 text-[13px] font-medium select-none">
                  All RC fields ({rcDisplayRows.length})
                </summary>
                <div className="border-t border-border divide-y divide-border max-h-72 overflow-y-auto">
                  {rcDisplayRows.map((row) => (
                    <div key={row.key} className="grid grid-cols-2 gap-2 px-3 py-2 text-[12px]">
                      <span className="text-text-secondary">{row.label}</span>
                      <span className="font-medium break-words">{row.value}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
            {isEdit && (
              <button
                type="button"
                className="btn btn-secondary mt-3"
                disabled={lookingUp || saving}
                onClick={() => runLookup(true)}
              >
                <RefreshCw size={14} /> Refetch RC
              </button>
            )}
          </div>
        </FormSection>

        <FormSection title="Vehicle images">
          <div className="sm:col-span-2">
            <p className="text-[12px] text-text-secondary mb-3">
              Up to 5 images. Multiple select supported. ({totalImages}/5)
            </p>
            <div className="flex flex-wrap gap-3">
              {visibleExisting.map((img) => (
                <div key={img.id} className="relative w-24 h-24 rounded-lg overflow-hidden border border-border">
                  <img src={img.url} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    className="absolute top-1 right-1 rounded-full bg-black/60 text-white p-0.5"
                    onClick={() => setRemoveImageIds((ids) => [...ids, img.id])}
                    aria-label="Remove"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              {previews.map((url, i) => (
                <div key={url} className="relative w-24 h-24 rounded-lg overflow-hidden border border-border">
                  <img src={url} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    className="absolute top-1 right-1 rounded-full bg-black/60 text-white p-0.5"
                    onClick={() => setNewImages((arr) => arr.filter((_, idx) => idx !== i))}
                    aria-label="Remove"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              {totalImages < 5 && (
                <button
                  type="button"
                  className="w-24 h-24 rounded-lg border border-dashed border-border flex flex-col items-center justify-center gap-1 text-text-secondary hover:border-primary hover:text-primary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving}
                >
                  <ImagePlus size={18} />
                  <span className="text-[10px]">Add</span>
                </button>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              multiple
              className="hidden"
              onChange={onPickImages}
            />
          </div>
        </FormSection>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => navigate(-1)}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || lookingUp}>
            {saving ? 'Saving…' : isEdit ? 'Update vehicle' : 'Create vehicle'}
          </button>
        </div>
      </form>
    </div>
  )
}
