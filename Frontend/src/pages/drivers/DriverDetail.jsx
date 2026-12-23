import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ExternalLink,
  FileText,
  IdCard,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  Store,
  Trash2,
} from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'
import Avatar from '../../components/ui/Avatar'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getDriver, deleteDriver, changeDriverVerification } from '../../api/drivers'

const DOC_LABELS = {
  aadhaar: 'Aadhaar Card',
  drivingLicence: 'Driving Licence',
  other: 'Other Document',
}

function Tile({ label, value }) {
  if (!value) return null
  return (
    <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
      <p className="text-[11px] text-text-secondary mb-0.5">{label}</p>
      <p className="text-[13px] font-medium text-text break-words">{value}</p>
    </div>
  )
}

export default function DriverDetail() {
  const { code } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { addToast } = useToast()

  const [driver, setDriver] = useState(null)
  const [loading, setLoading] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [verifying, setVerifying] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const json = await getDriver(code)
      setDriver(json.data || null)
    } catch (err) {
      setDriver(null)
      addToast(err.message || 'Failed to load driver', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!code || code === 'undefined' || !String(code).startsWith('drv_')) {
      addToast('Invalid driver link', 'error')
      navigate('/drivers', { replace: true })
      return
    }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  if (!driver) {
    return (
      <div className="card p-8 text-center">
        <p className="text-text-secondary mb-4">Driver not found.</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/drivers')}>
          Back to list
        </button>
      </div>
    )
  }

  const addr = driver.address || {}
  const docs = driver.documents || []
  const addressLine = [addr.street, addr.locality, addr.city, addr.state, addr.pincode]
    .filter(Boolean)
    .join(', ')
  const becameVendor = Boolean(driver.convertedVendor?.code || driver.becameVendor)
  const canConvert = can('drivers.convert') || can('vendors.create')

  const setVerification = async (verificationStatus) => {
    setVerifying(true)
    try {
      const json = await changeDriverVerification(code, verificationStatus)
      setDriver(json.data)
      addToast(`Marked ${verificationStatus.toLowerCase()}`, 'success')
    } catch (err) {
      addToast(err.message, 'error')
    } finally {
      setVerifying(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Driver profile"
        subtitle="KYC details, documents and verification"
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/drivers')}>
              <ArrowLeft size={14} /> Back
            </button>
            {can('drivers.edit') && !becameVendor && (
              <Link to={`/drivers/${code}/edit`} className="btn btn-primary">
                <Pencil size={14} /> Edit
              </Link>
            )}
            {canConvert && !becameVendor && (
              <Link to={`/drivers/${code}/become-vendor`} className="btn btn-secondary">
                <Store size={14} /> Become Vendor
              </Link>
            )}
            {becameVendor && driver.convertedVendor?.code && (
              <Link to={`/vendors/${driver.convertedVendor.code}`} className="btn btn-secondary">
                <Store size={14} /> View Vendor
              </Link>
            )}
            {can('drivers.verify') && !becameVendor && driver.verificationStatus !== 'VERIFIED' && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={verifying}
                onClick={() => setVerification('VERIFIED')}
              >
                <ShieldCheck size={14} /> Verify
              </button>
            )}
            {can('drivers.delete') && (
              <button
                type="button"
                className="btn btn-secondary text-danger"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} /> Delete
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 max-w-6xl mx-auto">
        <div className="card p-5 lg:col-span-1 h-fit lg:sticky lg:top-4">
          <div className="flex items-start gap-3 mb-4">
            <Avatar name={driver.name} size="xl" />
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-text leading-snug">{driver.name}</p>
              {driver.uniqueId ? (
                <p className="text-[12px] font-semibold tracking-wide text-primary mt-0.5">
                  {driver.uniqueId}
                </p>
              ) : null}
              <div className="mt-1.5 flex flex-wrap gap-2">
                <StatusBadge status={driver.verificationStatus || 'UNVERIFIED'} />
                <StatusBadge status={driver.availability === 'BUSY' ? 'BUSY' : 'FREE'} />
                <StatusBadge status={driver.status || 'ACTIVE'} />
                {becameVendor ? (
                  <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
                    Become Vendor
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-[12px]">
            <p className="flex items-center gap-2 text-text-secondary">
              <Mail size={13} className="text-primary shrink-0" />
              <span className="break-all">{driver.email}</span>
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Phone size={13} className="text-primary shrink-0" />
              {driver.phone}
            </p>
            {addressLine ? (
              <p className="flex items-start gap-2 text-text-secondary pt-2 border-t border-border">
                <MapPin size={13} className="text-primary shrink-0 mt-0.5" />
                <span>{addressLine}</span>
              </p>
            ) : null}
          </div>

          {can('drivers.verify') && (
            <div className="mt-4 pt-3 border-t border-border flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={verifying || driver.verificationStatus === 'UNVERIFIED'}
                onClick={() => setVerification('UNVERIFIED')}
              >
                Unverified
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={verifying || driver.verificationStatus === 'VERIFIED'}
                onClick={() => setVerification('VERIFIED')}
              >
                Verified
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm text-danger"
                disabled={verifying || driver.verificationStatus === 'REJECTED'}
                onClick={() => setVerification('REJECTED')}
              >
                Reject
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-3 flex items-center gap-2">
              <IdCard size={15} className="text-primary" /> Identity
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
                <p className="text-[11px] text-text-secondary mb-0.5">Assigned vendor</p>
                <p className={`text-[13px] font-semibold break-words ${driver.vendor?.name ? 'text-primary' : 'text-text'}`}>
                  {driver.vendor?.name
                    ? `${driver.vendor.name}${driver.vendor.uniqueId ? ` (${driver.vendor.uniqueId})` : ''}`
                    : 'Unassigned'}
                </p>
              </div>
              <Tile label="Licence number" value={driver.licenseNumber} />
              <Tile label="Aadhaar number" value={driver.aadhaarNumber} />
              <Tile label="Street" value={addr.street} />
              <Tile label="Locality" value={addr.locality} />
              <Tile label="City" value={addr.city} />
              <Tile label="State" value={addr.state} />
              <Tile label="PIN code" value={addr.pincode} />
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-3 flex items-center gap-2">
              <FileText size={15} className="text-primary" /> Documents
            </h3>
            {docs.length === 0 ? (
              <p className="text-[13px] text-text-secondary">No documents uploaded.</p>
            ) : (
              <ul className="space-y-2">
                {docs.map((d) => (
                  <li
                    key={d.id || d.url}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium truncate">
                        {DOC_LABELS[d.key] || d.name || d.originalName || 'Document'}
                      </p>
                      <p className="text-[11px] text-text-secondary truncate">
                        {d.originalName || d.mimeType || 'File'}
                      </p>
                    </div>
                    {d.url && (
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm px-2"
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <ConfirmationDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete Driver"
        message={`Delete "${driver.name}"? This cannot be undone.`}
        onConfirm={async () => {
          try {
            await deleteDriver(code)
            addToast('Driver deleted', 'success')
            navigate('/drivers')
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
