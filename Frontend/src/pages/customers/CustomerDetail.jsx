import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ExternalLink, FileText, Pencil, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getCustomer, deleteCustomer } from '../../api/customers'
import CustomerTypeBadge, { customerTypeLabel } from '../../components/ui/CustomerTypeBadge'

function Tile({ label, value }) {
  if (value == null || value === '') return null
  return (
    <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
      <p className="text-[11px] text-text-secondary mb-0.5">{label}</p>
      <p className="text-[13px] font-medium text-text break-words">{value}</p>
    </div>
  )
}

export default function CustomerDetail() {
  const { code } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { addToast } = useToast()

  const [customer, setCustomer] = useState(null)
  const [loading, setLoading] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!code || code === 'undefined' || !String(code).startsWith('cus_')) {
      addToast('Invalid customer link', 'error')
      navigate('/customers', { replace: true })
      return
    }
    ;(async () => {
      setLoading(true)
      try {
        const json = await getCustomer(code)
        setCustomer(json.data || null)
      } catch (err) {
        setCustomer(null)
        addToast(err.message || 'Failed to load customer', 'error')
      } finally {
        setLoading(false)
      }
    })()
  }, [code, addToast, navigate])

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  if (!customer) {
    return (
      <div className="card p-8 text-center">
        <p className="text-text-secondary mb-4">Customer not found.</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/customers')}>
          Back to list
        </button>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title={customer.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {customer.uniqueId ? (
              <span className="font-semibold tracking-wide text-primary text-[12px]">{customer.uniqueId}</span>
            ) : null}
            <span>{customer.phone}</span>
            <StatusBadge status={customer.status} />
            <CustomerTypeBadge type={customer.customerType} />
          </span>
        }
        actions={
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/customers')}>
              <ArrowLeft size={14} /> Back
            </button>
            {can('customers.edit') && (
              <Link to={`/customers/${customer.code}/edit`} className="btn btn-primary">
                <Pencil size={14} /> Edit
              </Link>
            )}
            {can('customers.delete') && (
              <button type="button" className="btn btn-secondary text-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} /> Delete
              </button>
            )}
          </div>
        }
      />

      <div className="space-y-4 max-w-4xl">
        <div className="card p-5">
          <h3 className="text-[14px] font-semibold mb-3">Contact</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Tile label="Customer ID" value={customer.uniqueId || '—'} />
            <Tile label="Name" value={customer.name} />
            <Tile label="Phone" value={customer.phone} />
            <Tile label="Alt phone" value={customer.altPhone || '—'} />
            <Tile label="Email" value={customer.email || '—'} />
            <Tile label="Type" value={customerTypeLabel(customer.customerType)} />
            <Tile label="Status" value={customer.status} />
          </div>
        </div>

        <div className="card p-5">
          <h3 className="text-[14px] font-semibold mb-3">Address</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Tile label="Locality" value={customer.locality || '—'} />
            <Tile label="City" value={customer.city || '—'} />
            <Tile label="State" value={customer.state || '—'} />
            <Tile label="Pincode" value={customer.pincode || '—'} />
            <Tile label="Street / landmark" value={customer.address || '—'} />
            <Tile label="Lead source" value={customer.leadSource || '—'} />
          </div>
        </div>

        {customer.convertedFromLead?.code ? (
          <div className="card p-5">
            <h3 className="text-[14px] font-semibold mb-3">Converted from lead</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
                <p className="text-[11px] text-text-secondary mb-0.5">Lead</p>
                <Link to={`/leads/${customer.convertedFromLead.code}`} className="text-[13px] font-medium text-primary">
                  {customer.convertedFromLead.uniqueId || customer.convertedFromLead.code}
                </Link>
              </div>
              <Tile label="Lead name" value={customer.convertedFromLead.name || '—'} />
            </div>
          </div>
        ) : null}

        <div className="card p-5">
          <h3 className="text-[14px] font-semibold text-text mb-3 flex items-center gap-2">
            <FileText size={15} className="text-primary" /> Documents
          </h3>
          {(customer.documents || []).length === 0 ? (
            <p className="text-[13px] text-text-secondary">No documents uploaded.</p>
          ) : (
            <ul className="space-y-2">
              {(customer.documents || []).map((d) => (
                <li
                  key={d.id || d.url}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium truncate">
                      {d.name || d.originalName || 'Document'}
                    </p>
                    <p className="text-[11px] text-text-secondary truncate">
                      {d.originalName || d.mimeType || 'File'}
                    </p>
                  </div>
                  {d.url ? (
                    <a
                      href={d.url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-ghost btn-sm px-2"
                    >
                      <ExternalLink size={14} />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        {customer.notes ? (
          <div className="card p-5">
            <h3 className="text-[14px] font-semibold mb-2">Notes</h3>
            <p className="text-[13px] text-text whitespace-pre-wrap">{customer.notes}</p>
          </div>
        ) : null}
      </div>

      <ConfirmationDialog
        open={confirmDelete}
        title="Delete customer?"
        message={`Remove ${customer.name}${customer.uniqueId ? ` (${customer.uniqueId})` : ''}?`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteCustomer(customer.code)
            addToast('Customer deleted', 'success')
            navigate('/customers')
          } catch (err) {
            addToast(err.message || 'Delete failed', 'error')
          }
        }}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  )
}
