import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, Briefcase, Building2, ExternalLink, FileText, Mail, MapPin, MapPinned, Pencil, Phone, Shield, Trash2,
} from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'
import Avatar from '../../components/ui/Avatar'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import PermissionMatrix from '../../components/permissions/PermissionMatrix'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getStaff, deleteStaff, setStaffPermissions } from '../../api/staff'
import { getPermissionCatalog } from '../../api/permissions'
import { listZonesForEmployee } from '../../api/zones'

export default function EmployeeDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { addToast } = useToast()

  const [employee, setEmployee] = useState(null)
  const [loading, setLoading] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [permGroups, setPermGroups] = useState([])
  const [grantKeys, setGrantKeys] = useState([])
  const [denyKeys, setDenyKeys] = useState([])
  const [permSaving, setPermSaving] = useState(false)
  const [permLoading, setPermLoading] = useState(false)
  const [zones, setZones] = useState([])
  const [zonesLoading, setZonesLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await getStaff(id)
        if (!cancelled) {
          const data = json.data || null
          setEmployee(data)
          setGrantKeys([...(data?.effective?.grant || data?.permissionOverrides?.grant || [])])
          setDenyKeys([...(data?.effective?.deny || data?.permissionOverrides?.deny || [])])
        }
      } catch (err) {
        if (!cancelled) {
          setEmployee(null)
          addToast(err.message || 'Failed to load employee', 'error')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [id, addToast])

  useEffect(() => {
    if (!id) return undefined
    let cancelled = false
    ;(async () => {
      setZonesLoading(true)
      try {
        const json = await listZonesForEmployee(id, { status: 'ACTIVE', limit: 50 })
        if (!cancelled) setZones(Array.isArray(json.data) ? json.data : [])
      } catch {
        if (!cancelled) setZones([])
      } finally {
        if (!cancelled) setZonesLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id])

  useEffect(() => {
    if (!can('staff.permissions')) return undefined
    let cancelled = false
    ;(async () => {
      setPermLoading(true)
      try {
        const json = await getPermissionCatalog()
        if (!cancelled) setPermGroups(json.data?.groups || [])
      } catch {
        if (!cancelled) setPermGroups([])
      } finally {
        if (!cancelled) setPermLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [can])

  const saveEmployeePermissions = async () => {
    setPermSaving(true)
    try {
      const json = await setStaffPermissions(id, { grant: grantKeys, deny: denyKeys })
      setEmployee(json.data || employee)
      setGrantKeys([...(json.data?.effective?.grant || grantKeys)])
      setDenyKeys([...(json.data?.effective?.deny || denyKeys)])
      addToast('Employee permissions saved', 'success')
    } catch (err) {
      addToast(err.message || 'Failed to save permissions', 'error')
    } finally {
      setPermSaving(false)
    }
  }

  const handleDelete = async () => {
    try {
      await deleteStaff(id)
      addToast('Employee deleted', 'success')
      navigate('/employees')
    } catch (err) {
      addToast(err.message || 'Delete failed', 'error')
    }
  }

  if (loading) {
    return (
      <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
    )
  }

  if (!employee) {
    return (
      <div className="card p-8 text-center">
        <p className="text-text-secondary mb-4">Employee not found.</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/employees')}>
          Back to list
        </button>
      </div>
    )
  }

  const addr = employee.address || {}
  const docs = employee.documents || []

  return (
    <div>
      <PageHeader
        title={employee.name}
        subtitle={employee.email}
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/employees')}>
              <ArrowLeft size={14} /> Back
            </button>
            {can('staff.edit') && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/employees/${id}/edit`)}
              >
                <Pencil size={14} /> Edit
              </button>
            )}
            {can('staff.delete') && (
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 max-w-5xl mx-auto">
        <div className="card p-5 lg:col-span-1">
          <div className="flex items-center gap-3 mb-4">
            <Avatar name={employee.name} size="lg" />
            <div>
              <p className="text-[15px] font-semibold text-text">{employee.name}</p>
              {employee.uniqueId ? (
                <p className="text-[12px] font-semibold tracking-wide text-primary mt-0.5">
                  {employee.uniqueId}
                </p>
              ) : null}
              <div className="mt-1">
                <StatusBadge status={employee.status || 'ACTIVE'} />
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-[12px]">
            <p className="flex items-center gap-2 text-text-secondary">
              <Mail size={13} className="shrink-0" /> {employee.email}
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Phone size={13} className="shrink-0" /> {employee.phone || '—'}
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Building2 size={13} className="shrink-0" /> {employee.department?.name || 'No department'}
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Briefcase size={13} className="shrink-0" /> {employee.designation?.name || 'No designation'}
            </p>
            {(addr.street || addr.city) && (
              <p className="flex items-start gap-2 text-text-secondary pt-2 border-t border-border">
                <MapPin size={13} className="shrink-0 mt-0.5" />
                <span>
                  {[addr.street, addr.locality, addr.city, addr.state, addr.pincode]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-[14px] font-semibold text-text flex items-center gap-2">
                <MapPinned size={15} className="text-primary" /> Assigned zones
              </h3>
              {can('zones.view') ? (
                <Link to="/zones" className="text-[12px] font-medium text-primary hover:underline">
                  Manage zones
                </Link>
              ) : null}
            </div>
            {zonesLoading ? (
              <p className="text-[12px] text-text-secondary">Loading zones…</p>
            ) : zones.length === 0 ? (
              <p className="text-[12px] text-text-secondary">
                No zones assigned. Open Zones → Assign employees to add this person to a zone.
              </p>
            ) : (
              <ul className="space-y-2">
                {zones.map((z) => (
                  <li
                    key={z._id || z.id}
                    className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-muted px-3 py-2.5"
                  >
                    <span
                      className="inline-block h-3 w-3 rounded-sm shrink-0 ring-1 ring-black/10"
                      style={{ background: z.color || '#2563EB' }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-text truncate">{z.name}</p>
                      {z.description ? (
                        <p className="text-[11px] text-text-secondary truncate">{z.description}</p>
                      ) : null}
                    </div>
                    <StatusBadge status={z.status || 'ACTIVE'} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-3">Role & access</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
              <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
                <p className="text-[11px] text-text-secondary mb-0.5">Department</p>
                <p className="font-medium">{employee.department?.name || '—'}</p>
              </div>
              <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
                <p className="text-[11px] text-text-secondary mb-0.5">Designation</p>
                <p className="font-medium">{employee.designation?.name || '—'}</p>
              </div>
              <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5 sm:col-span-2">
                <p className="text-[11px] text-text-secondary mb-0.5">Effective permissions</p>
                <p className="font-medium">
                  {employee.isSuperAdmin
                    ? 'Super admin — full access'
                    : `${(employee.permissions || []).length} keys (designation + grant − deny)`}
                </p>
              </div>
            </div>
          </div>

          {can('staff.permissions') && !employee.isSuperAdmin && (
            <div className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                <div>
                  <h3 className="text-[14px] font-semibold text-text flex items-center gap-2">
                    <Shield size={15} className="text-primary" /> Permission overrides
                  </h3>
                  <p className="text-[12px] text-text-secondary mt-1">
                    Inherit from designation, or Grant / Deny for this employee only.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={permSaving || permLoading}
                  onClick={saveEmployeePermissions}
                >
                  {permSaving ? 'Saving…' : 'Save overrides'}
                </button>
              </div>
              {permLoading ? (
                <p className="text-[13px] text-text-secondary py-4">Loading catalog…</p>
              ) : (
                <PermissionMatrix
                  mode="override"
                  groups={permGroups}
                  baseKeys={employee.effective?.base || employee.designation?.permissions || []}
                  grantKeys={grantKeys}
                  denyKeys={denyKeys}
                  onChangeOverrides={({ grant, deny }) => {
                    setGrantKeys(grant)
                    setDenyKeys(deny)
                  }}
                  disabled={permSaving}
                />
              )}
            </div>
          )}

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-3">Documents</h3>
            {docs.length === 0 ? (
              <p className="text-[13px] text-text-secondary">No documents uploaded.</p>
            ) : (
              <ul className="space-y-2">
                {docs.map((doc) => (
                  <li
                    key={doc._id || doc.url}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText size={15} className="text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium truncate">{doc.name}</p>
                        <p className="text-[11px] text-text-secondary truncate">
                          {doc.originalName || doc.mimeType || 'File'}
                        </p>
                      </div>
                    </div>
                    {doc.url && (
                      <a
                        href={doc.url}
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
            )}
          </div>

          {can('staff.edit') && (
            <div className="flex justify-end">
              <Link to={`/employees/${id}/edit`} className="btn btn-primary">
                <Pencil size={14} /> Edit employee
              </Link>
            </div>
          )}
        </div>
      </div>

      <ConfirmationDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete Employee"
        message={`Delete "${employee.name}"? This cannot be undone.`}
        onConfirm={handleDelete}
      />
    </div>
  )
}
