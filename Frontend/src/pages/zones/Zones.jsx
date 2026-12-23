import { useCallback, useEffect, useState } from 'react'
import { Plus, Pencil, Trash2, MapPinned, Eye, UserPlus } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import StatusToggle from '../../components/ui/StatusToggle'
import ActionMenu from '../../components/ui/ActionMenu'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import EmptyState from '../../components/ui/EmptyState'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import Pagination from '../../components/ui/Pagination'
import ZoneMapDraw from '../../components/zones/ZoneMapDraw'
import ZoneMapPreview from '../../components/zones/ZoneMapPreview'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listZones,
  createZone,
  updateZone,
  deleteZone,
  changeZoneStatus,
  assignZoneEmployees,
} from '../../api/zones'
import { listStaff } from '../../api/staff'

const emptyForm = {
  name: '',
  description: '',
  color: '#2563EB',
  polygon: [],
  assignedEmployees: [],
}

function empIdsFromZone(row) {
  return (row?.assignedEmployees || [])
    .map((e) => e?._id || e?.id || e)
    .filter(Boolean)
    .map(String)
}

function EmployeeChecklist({ employees, selectedIds, onToggle, onSelectAll, onClearAll }) {
  if (!employees.length) {
    return (
      <p className="text-[12px] text-text-secondary">
        No active employees found. Add staff under Organization → Employees.
      </p>
    )
  }
  const allIds = employees.map((e) => String(e._id || e.id))
  const allSelected = allIds.length > 0 && allIds.every((id) => selectedIds.includes(id))

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-text-secondary">
          Tick <strong>multiple</strong> employees. More than one person can be assigned to a zone.
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className="text-[11px] font-semibold text-primary hover:underline"
            onClick={() => onSelectAll?.(allIds)}
          >
            {allSelected ? 'All selected' : 'Select all'}
          </button>
          <button
            type="button"
            className="text-[11px] font-semibold text-text-secondary hover:underline"
            onClick={() => onClearAll?.()}
            disabled={!selectedIds.length}
          >
            Clear
          </button>
        </div>
      </div>
      <div className="max-h-52 overflow-y-auto rounded-lg border border-border divide-y divide-border">
        {employees.map((emp) => {
          const id = String(emp._id || emp.id)
          const checked = selectedIds.includes(id)
          return (
            <label
              key={id}
              className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-surface-muted ${
                checked ? 'bg-primary/5' : ''
              }`}
            >
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-border text-primary"
                checked={checked}
                onChange={() => onToggle(id)}
              />
              <span className="text-[13px] text-text">
                {emp.name || emp.email}
                {emp.uniqueId || emp.code ? (
                  <span className="text-text-secondary text-[11px] ml-1.5">
                    ({emp.uniqueId || emp.code})
                  </span>
                ) : null}
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

export default function Zones() {
  const { can } = useAuth()
  const { addToast } = useToast()
  const { page, search, limit, searchInput, setSearchInput, setPage } = useListQuery({
    defaultLimit: 10,
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [employees, setEmployees] = useState([])

  const [viewZone, setViewZone] = useState(null)
  const [assignZone, setAssignZone] = useState(null)
  const [assignIds, setAssignIds] = useState([])
  const [assignSaving, setAssignSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search

      const json = await listZones(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })

      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load zones', 'error')
      setRows([])
      setPagination({ total: 0, pages: 1, limit })
    } finally {
      setLoading(false)
    }
  }, [page, search, limit, addToast, setPage])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const json = await listStaff({ status: 'ACTIVE', limit: 100 })
        if (!cancelled) {
          setEmployees(Array.isArray(json.data) ? json.data : [])
        }
      } catch {
        if (!cancelled) setEmployees([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const openCreate = () => {
    setEditing(null)
    setForm({ ...emptyForm })
    setModalOpen(true)
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm({
      name: row.name || '',
      description: row.description || '',
      color: row.color || '#2563EB',
      polygon: Array.isArray(row.polygon)
        ? row.polygon.map((p) => ({ lat: p.lat, lng: p.lng }))
        : [],
      assignedEmployees: empIdsFromZone(row),
    })
    setModalOpen(true)
  }

  const openView = (row) => setViewZone(row)

  const openAssign = (row) => {
    setAssignZone(row)
    setAssignIds(empIdsFromZone(row))
  }

  const toggleFormEmployee = (id) => {
    const sid = String(id)
    setForm((f) => {
      const has = f.assignedEmployees.includes(sid)
      return {
        ...f,
        assignedEmployees: has
          ? f.assignedEmployees.filter((x) => x !== sid)
          : [...f.assignedEmployees, sid],
      }
    })
  }

  const toggleAssignEmployee = (id) => {
    const sid = String(id)
    setAssignIds((prev) =>
      prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid]
    )
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      addToast('Zone name is required', 'error')
      return
    }
    if (!Array.isArray(form.polygon) || form.polygon.length < 3) {
      addToast(
        'Finish the zone first: draw 3+ corners, then click Finish shape',
        'error'
      )
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        color: form.color || '#2563EB',
        polygon: form.polygon,
        assignedEmployees: form.assignedEmployees,
      }
      if (editing) {
        await updateZone(editing._id || editing.id, payload)
        addToast('Zone updated', 'success')
      } else {
        await createZone(payload)
        addToast('Zone created', 'success')
      }
      setModalOpen(false)
      load()
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleAssignSave = async () => {
    if (!assignZone) return
    setAssignSaving(true)
    try {
      const json = await assignZoneEmployees(assignZone._id || assignZone.id, assignIds)
      addToast('Employees assigned', 'success')
      setAssignZone(null)
      if (viewZone && String(viewZone._id || viewZone.id) === String(assignZone._id || assignZone.id)) {
        setViewZone(json.data || { ...assignZone, assignedEmployees: json.data?.assignedEmployees })
      }
      load()
    } catch (err) {
      addToast(err.message || 'Assign failed', 'error')
    } finally {
      setAssignSaving(false)
    }
  }

  const viewEmps = Array.isArray(viewZone?.assignedEmployees) ? viewZone.assignedEmployees : []

  return (
    <div>
      <PageHeader
        title="Zones"
        subtitle="Draw service areas, view them on the map, and assign employees per zone."
        actions={
          can('zones.create') ? (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={15} /> Add Zone
            </button>
          ) : null
        }
      />

      <div className="mb-4 max-w-sm">
        <SearchInput value={searchInput} onChange={setSearchInput} placeholder="Search zones..." />
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={search ? 'No matches' : 'No zones'}
            description={
              search
                ? `No zones found for “${search}”.`
                : 'Create a zone and draw its boundary on the map.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Zone', 'Assigned employees', 'Points', 'Status', 'Actions'].map(
                    (h) => (
                      <th
                        key={h}
                        className="px-4 py-2.5 text-left text-[11px] font-semibold text-text-secondary uppercase tracking-wide"
                      >
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const emps = Array.isArray(row.assignedEmployees) ? row.assignedEmployees : []
                  return (
                    <tr
                      key={row._id || row.id}
                      className="border-b border-border last:border-0 hover:bg-surface-muted"
                    >
                      <td className="px-4 py-3 text-[12px] font-medium text-text-secondary w-16">
                        {(page - 1) * limit + index + 1}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="flex items-center gap-2 text-left"
                          onClick={() => openView(row)}
                        >
                          <span
                            className="inline-block h-3 w-3 rounded-sm shrink-0 ring-1 ring-black/10"
                            style={{ background: row.color || '#2563EB' }}
                          />
                          <div>
                            <p className="text-[13px] font-medium text-primary hover:underline">
                              {row.name}
                            </p>
                            {row.description ? (
                              <p className="text-[11px] text-text-secondary truncate max-w-[220px]">
                                {row.description}
                              </p>
                            ) : null}
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">
                        {emps.length === 0 ? (
                          <span className="text-text-secondary">None</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {emps.slice(0, 4).map((e) => (
                              <span
                                key={e._id || e.id || e.name}
                                className="inline-flex rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary"
                              >
                                {e.name || e.email || '—'}
                              </span>
                            ))}
                            {emps.length > 4 ? (
                              <span className="text-[11px] text-text-secondary">
                                +{emps.length - 4}
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">
                        {Array.isArray(row.polygon) ? row.polygon.length : 0}
                      </td>
                      <td className="px-4 py-3">
                        <StatusToggle
                          status={row.status || 'ACTIVE'}
                          disabled={!can('zones.status')}
                          onChange={async (next) => {
                            try {
                              await changeZoneStatus(row._id || row.id, next)
                              addToast(`Marked ${next.toLowerCase()}`, 'success')
                              load()
                            } catch (err) {
                              addToast(err.message, 'error')
                            }
                          }}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <ActionMenu
                          items={[
                            {
                              key: 'view',
                              label: 'View',
                              icon: Eye,
                              tone: 'primary',
                              onClick: () => openView(row),
                            },
                            {
                              key: 'assign',
                              label: 'Assign employees',
                              icon: UserPlus,
                              tone: 'primary',
                              hidden: !can('zones.edit'),
                              onClick: () => openAssign(row),
                            },
                            {
                              key: 'edit',
                              label: 'Edit',
                              icon: Pencil,
                              tone: 'primary',
                              hidden: !can('zones.edit'),
                              onClick: () => openEdit(row),
                            },
                            {
                              key: 'delete',
                              label: 'Delete',
                              icon: Trash2,
                              tone: 'danger',
                              hidden: !can('zones.delete'),
                              onClick: () => setDeleteTarget(row),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={page}
          totalPages={pagination.pages}
          total={pagination.total}
          pageSize={pagination.limit}
          onChange={setPage}
        />
      </div>

      {/* Create / Edit */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Zone' : 'Add Zone'}
        size="xl"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
              {saving ? 'Saving…' : 'Save zone'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Zone name" required>
              <input
                className="form-input"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Dehradun North"
              />
            </FormField>
            <FormField label="Color on map">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  className="h-10 w-12 rounded border border-border cursor-pointer bg-white p-1"
                  value={form.color || '#2563EB'}
                  onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                />
                <input
                  className="form-input font-mono text-[12px]"
                  value={form.color || '#2563EB'}
                  onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                />
              </div>
            </FormField>
          </div>

          <FormField label="Description (optional)">
            <textarea
              className="form-input min-h-[64px]"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Optional note for this service area"
            />
          </FormField>

          <FormField label="Map boundary" required>
            {modalOpen ? (
              <ZoneMapDraw
                key={editing?._id || editing?.id || 'new'}
                polygon={form.polygon}
                color={form.color || '#2563EB'}
                onChange={(polygon) => setForm((f) => ({ ...f, polygon }))}
                height={340}
              />
            ) : null}
            <p className="text-[11px] text-text-secondary mt-1.5 flex items-center gap-1">
              <MapPinned size={12} />
              {form.polygon?.length >= 3
                ? `${form.polygon.length} points — ready to save`
                : 'Not finished yet — need 3+ points + Finish shape'}
            </p>
          </FormField>

          <FormField label="Assigned employees (multiple OK)">
            <EmployeeChecklist
              employees={employees}
              selectedIds={form.assignedEmployees}
              onToggle={toggleFormEmployee}
              onSelectAll={(ids) => setForm((f) => ({ ...f, assignedEmployees: ids }))}
              onClearAll={() => setForm((f) => ({ ...f, assignedEmployees: [] }))}
            />
          </FormField>
        </div>
      </Modal>

      {/* View */}
      <Modal
        open={!!viewZone}
        onClose={() => setViewZone(null)}
        title={viewZone ? `Zone: ${viewZone.name}` : 'Zone'}
        size="xl"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setViewZone(null)}>
              Close
            </button>
            {can('zones.edit') && viewZone ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    const z = viewZone
                    setViewZone(null)
                    openAssign(z)
                  }}
                >
                  <UserPlus size={14} /> Assign employees
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const z = viewZone
                    setViewZone(null)
                    openEdit(z)
                  }}
                >
                  <Pencil size={14} /> Edit
                </button>
              </>
            ) : null}
          </>
        }
      >
        {viewZone ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className="inline-block h-3.5 w-3.5 rounded-sm ring-1 ring-black/10"
                style={{ background: viewZone.color || '#2563EB' }}
              />
              <StatusToggle status={viewZone.status || 'ACTIVE'} disabled />
              <span className="text-[12px] text-text-secondary">
                {Array.isArray(viewZone.polygon) ? viewZone.polygon.length : 0} map points
              </span>
            </div>
            {viewZone.description ? (
              <p className="text-[13px] text-text-secondary">{viewZone.description}</p>
            ) : null}

            <ZoneMapPreview
              key={viewZone._id || viewZone.id}
              polygon={viewZone.polygon}
              color={viewZone.color || '#2563EB'}
              height={300}
            />

            <div>
              <h4 className="text-[13px] font-semibold text-text mb-2">Assigned employees</h4>
              {viewEmps.length === 0 ? (
                <p className="text-[12px] text-text-secondary">
                  No employees assigned yet. Use Assign employees.
                </p>
              ) : (
                <ul className="rounded-lg border border-border divide-y divide-border">
                  {viewEmps.map((e) => (
                    <li
                      key={e._id || e.id}
                      className="px-3 py-2.5 text-[13px] flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-text">{e.name || e.email}</span>
                      <span className="text-[11px] text-text-secondary">
                        {e.uniqueId || e.code || e.email || ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Assign employees */}
      <Modal
        open={!!assignZone}
        onClose={() => setAssignZone(null)}
        title={assignZone ? `Assign employees — ${assignZone.name}` : 'Assign employees'}
        size="md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAssignZone(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={assignSaving}
              onClick={handleAssignSave}
            >
              {assignSaving ? 'Saving…' : 'Save assignment'}
            </button>
          </>
        }
      >
        <p className="text-[12px] text-text-secondary mb-3">
          You can assign <strong>more than one</strong> employee to a zone. Selected employees will see this zone on their profile.
        </p>
        <EmployeeChecklist
          employees={employees}
          selectedIds={assignIds}
          onToggle={toggleAssignEmployee}
          onSelectAll={(ids) => setAssignIds(ids)}
          onClearAll={() => setAssignIds([])}
        />
        <p className="text-[11px] text-text-secondary mt-2">
          {assignIds.length} employee{assignIds.length === 1 ? '' : 's'} selected
        </p>
      </Modal>

      <ConfirmationDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Zone"
        message={`Delete zone "${deleteTarget?.name}"? This cannot be undone.`}
        onConfirm={async () => {
          try {
            await deleteZone(deleteTarget._id || deleteTarget.id)
            addToast('Zone deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
