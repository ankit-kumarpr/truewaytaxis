import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Building2,
  CreditCard,
  ExternalLink,
  FileText,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Trash2,
  UserRound,
} from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'
import Avatar from '../../components/ui/Avatar'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getVendor, deleteVendor } from '../../api/vendors'

const DOC_LABELS = {
  cancelledCheque: 'Cancelled Cheque / Bank Proof',
  aadhaar: 'Aadhaar Document',
  pan: 'PAN Document',
  companyRegistration: 'Company Registration',
  gstCertificate: 'GST Certificate',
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

function Section({ icon: Icon, title, children, empty }) {
  return (
    <div className="card p-5">
      <h3 className="text-[14px] font-semibold text-text mb-3 flex items-center gap-2">
        <Icon size={15} className="text-primary" /> {title}
      </h3>
      {empty ? (
        <p className="text-[13px] text-text-secondary">No details added.</p>
      ) : (
        children
      )}
    </div>
  )
}

export default function VendorDetail() {
  const { code } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { addToast } = useToast()

  const [vendor, setVendor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!code || code === 'undefined' || !String(code).startsWith('vnd_')) {
        setVendor(null)
        setLoading(false)
        addToast('Invalid vendor link', 'error')
        navigate('/vendors', { replace: true })
        return
      }

      setLoading(true)
      try {
        const json = await getVendor(code)
        if (!cancelled) setVendor(json.data || null)
      } catch (err) {
        if (!cancelled) {
          setVendor(null)
          addToast(err.message || 'Failed to load vendor', 'error')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [code, addToast, navigate])

  const handleDelete = async () => {
    try {
      await deleteVendor(code)
      addToast('Vendor deleted', 'success')
      navigate('/vendors')
    } catch (err) {
      addToast(err.message || 'Delete failed', 'error')
    }
  }

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  if (!vendor) {
    return (
      <div className="card p-8 text-center">
        <p className="text-text-secondary mb-4">Vendor not found.</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/vendors')}>
          Back to list
        </button>
      </div>
    )
  }

  const addr = vendor.address || {}
  const bank = vendor.bank || {}
  const emergency = vendor.emergencyContact || {}
  const docs = vendor.documents || []
  const addressLine = [addr.line1, addr.line2, addr.city, addr.state, addr.pincode, addr.country]
    .filter(Boolean)
    .join(', ')

  const companyTiles = [
    ['Vendor type', vendor.vendorType?.name],
    ['Contact person', vendor.contactPerson],
    ['Owner name', vendor.ownerName],
    ['GST', vendor.gstNumber],
    ['Company reg. no.', vendor.companyRegistrationNo],
    ['PAN', vendor.panNumber],
    ['Aadhaar', vendor.aadhaarNumber],
  ].filter(([, v]) => Boolean(v))

  const bankTiles = [
    ['Account holder', bank.accountHolderName],
    ['Bank name', bank.bankName],
    ['Account number', bank.accountNumber],
    ['IFSC', bank.ifscCode],
  ].filter(([, v]) => Boolean(v))

  const emergencyTiles = [
    ['Name', emergency.name],
    ['Relationship', emergency.relationship],
    ['Phone', emergency.phone],
  ].filter(([, v]) => Boolean(v))

  return (
    <div>
      <PageHeader
        title="Vendor profile"
        subtitle="View company, address, bank and documents"
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/vendors')}>
              <ArrowLeft size={14} /> Back
            </button>
            {can('vendors.edit') && (
              <Link to={`/vendors/${code}/edit`} className="btn btn-primary">
                <Pencil size={14} /> Edit
              </Link>
            )}
            {can('vendors.delete') && (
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
            <Avatar name={vendor.name} size="xl" />
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-text leading-snug">{vendor.name}</p>
              {vendor.uniqueId ? (
                <p className="text-[12px] font-semibold tracking-wide text-primary mt-0.5">
                  {vendor.uniqueId}
                </p>
              ) : null}
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <StatusBadge status={vendor.status || 'ACTIVE'} />
                {vendor.vendorType?.name ? (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary-light text-primary font-medium">
                    {vendor.vendorType.name}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-[12px]">
            <p className="flex items-center gap-2 text-text-secondary">
              <Mail size={13} className="shrink-0 text-primary" />
              <span className="break-all">{vendor.email || '—'}</span>
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <span className="text-[11px] font-semibold text-primary shrink-0 w-[13px] text-center">
                @
              </span>
              <span className="break-all">{vendor.username || '—'}</span>
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Phone size={13} className="shrink-0 text-primary" />
              {vendor.phone || '—'}
              {vendor.alternatePhone ? (
                <span className="text-text-secondary/80">· {vendor.alternatePhone}</span>
              ) : null}
            </p>
            {addressLine ? (
              <p className="flex items-start gap-2 text-text-secondary pt-2 border-t border-border">
                <MapPin size={13} className="shrink-0 mt-0.5 text-primary" />
                <span>{addressLine}</span>
              </p>
            ) : null}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <Section icon={Building2} title="Company details" empty={companyTiles.length === 0}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {companyTiles.map(([label, value]) => (
                <Tile key={label} label={label} value={value} />
              ))}
            </div>
          </Section>

          <Section icon={MapPin} title="Address" empty={!addressLine && emergencyTiles.length === 0}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Tile label="Address line 1" value={addr.line1} />
              <Tile label="Address line 2" value={addr.line2} />
              <Tile label="City" value={addr.city} />
              <Tile label="State" value={addr.state} />
              <Tile label="PIN code" value={addr.pincode} />
              <Tile label="Country" value={addr.country} />
            </div>
            {emergencyTiles.length > 0 && (
              <div className="mt-4 pt-3 border-t border-border">
                <p className="text-[12px] font-semibold text-text mb-2 flex items-center gap-1.5">
                  <UserRound size={13} className="text-primary" /> Emergency contact
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {emergencyTiles.map(([label, value]) => (
                    <Tile key={label} label={label} value={value} />
                  ))}
                </div>
              </div>
            )}
          </Section>

          <Section icon={CreditCard} title="Bank details" empty={bankTiles.length === 0}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {bankTiles.map(([label, value]) => (
                <Tile key={label} label={label} value={value} />
              ))}
            </div>
          </Section>

          <Section icon={FileText} title="Documents" empty={docs.length === 0}>
            <ul className="space-y-2">
              {docs.map((d) => (
                <li
                  key={d.id || d.url}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText size={15} className="text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium truncate">
                        {DOC_LABELS[d.key] || d.name || d.originalName || 'Document'}
                      </p>
                      <p className="text-[11px] text-text-secondary truncate">
                        {d.originalName || d.mimeType || 'File'}
                      </p>
                    </div>
                  </div>
                  {d.url && (
                    <a
                      href={d.url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-ghost btn-sm px-2 shrink-0"
                      title="Open"
                    >
                      <ExternalLink size={14} />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>

      <ConfirmationDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete Vendor"
        message={`Delete "${vendor.name}"? This cannot be undone.`}
        onConfirm={handleDelete}
      />
    </div>
  )
}
