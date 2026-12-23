import { useCallback, useEffect, useState } from 'react'
import { Plus, Pencil, Trash2, Shield } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import StatusToggle from '../../components/ui/StatusToggle'
import ActionMenu from '../../components/ui/ActionMenu'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import EmptyState from '../../components/ui/EmptyState'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import Pagination from '../../components/ui/Pagination'
import PermissionMatrix from '../../components/permissions/PermissionMatrix'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listDesignations,
  createDesignation,
  updateDesignation,
  deleteDesignation,
  changeDesignationStatus,
  setDesignationPermissions,
} from '../../api/designations'
import { listDepartments } from '../../api/departments'
import { getPermissionCatalog } from '../../api/permissions'

export default function Designations() {
  const { can } = useAuth()
  const { addToast } = useToast()
  const { page, search, limit, searchInput, setSearchInput, setPage } = useListQuery({ defaultLimit: 10 })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [departments, setDepartments] = useState([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ name: '', department: '' })
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [permOpen, setPermOpen] = useState(false)
  const [permTarget, setPermTarget] = useState(null)
  const [permGroups, setPermGroups] = useState([])
  const [permKeys, setPermKeys] = useState([])
  const [permSaving, setPermSaving] = useState(false)
  const [permLoading, setPermLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search

      const [desig, deps] = await Promise.all([
        listDesignations(params),
        listDepartments({ limit: 100 }),
      ])

      setRows(Array.isArray(desig.data) ? desig.data : [])
      setPagination({
        total: desig.pagination?.total ?? 0,
        pages: Math.max(1, desig.pagination?.pages ?? 1),
        limit: desig.pagination?.limit ?? limit,
      })
      setDepartments(Array.isArray(deps.data) ? deps.data : [])

      // If current page is past last page (e.g. after delete), snap back
      const pages = Math.max(1, desig.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load designations', 'error')
      setRows([])
      setPagination({ total: 0, pages: 1, limit })
    } finally {
      setLoading(false)
    }
  }, [page, search, limit, addToast, setPage])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', department: departments[0]?._id || departments[0]?.id || '' })
    setModalOpen(true)
  }

  const refId = (value) => {
    if (!value) return ''
    if (typeof value === 'string') return value
    return String(value._id || value.id || '')
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm({
      name: row.name || '',
      department: refId(row.department),
    })
    setModalOpen(true)
  }

  const openPermissions = async (row) => {
    setPermTarget(row)
    setPermKeys([...(row.permissions || [])])
    setPermOpen(true)
    setPermLoading(true)
    try {
      const json = await getPermissionCatalog()
      setPermGroups(json.data?.groups || [])
    } catch (err) {
      addToast(err.message || 'Failed to load permission catalog', 'error')
      setPermGroups([])
    } finally {
      setPermLoading(false)
    }
  }

  const savePermissions = async () => {
    if (!permTarget) return
    setPermSaving(true)
    try {
      await setDesignationPermissions(permTarget._id || permTarget.id, permKeys)
      addToast('Designation permissions saved', 'success')
      setPermOpen(false)
      load()
    } catch (err) {
      addToast(err.message || 'Failed to save permissions', 'error')
    } finally {
      setPermSaving(false)
    }
  }

  const handleSave = async () => {
    if (!form.name.trim() || !form.department) {
      addToast('Name and department are required', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = { name: form.name.trim(), department: form.department }
      if (editing) {
        const id = refId(editing)
        if (!id) {
          addToast('Invalid designation id', 'error')
          return
        }
        await updateDesignation(id, payload)
        addToast('Designation updated', 'success')
      } else {
        await createDesignation(payload)
        addToast('Designation created', 'success')
      }
      setModalOpen(false)
      load()
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Designations"
        subtitle="Roles within each department."
        actions={
          can('designations.create') ? (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={15} /> Add Designation
            </button>
          ) : null
        }
      />

      <div className="mb-4 max-w-sm">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search designations..."
        />
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={search ? 'No matches' : 'No designations'}
            description={
              search
                ? `No designations found for “${search}”.`
                : 'Create designations under a department.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Name', 'Department', 'Status', 'Permissions', 'Actions'].map((h) => (
                    <th
                      key={h}
                      className="px-4 py-2.5 text-left text-[11px] font-semibold text-text-secondary uppercase tracking-wide"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row._id || row.id} className="border-b border-border last:border-0 hover:bg-surface-muted">
                    <td className="px-4 py-3 text-[12px] font-medium text-text-secondary w-16">
                      {(page - 1) * limit + index + 1}
                    </td>
                    <td className="px-4 py-3 text-[13px] font-medium">{row.name}</td>
                    <td className="px-4 py-3 text-[12px] text-text-secondary">
                      {row.department?.name || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusToggle
                        status={row.status || 'ACTIVE'}
                        disabled={!can('designations.status')}
                        onChange={async (next) => {
                          try {
                            await changeDesignationStatus(row._id || row.id, next)
                            addToast(`Marked ${next.toLowerCase()}`, 'success')
                            load()
                          } catch (err) {
                            addToast(err.message, 'error')
                          }
                        }}
                      />
                    </td>
                    <td className="px-4 py-3 text-[12px] text-text-secondary">
                      {(row.permissions || []).length} keys
                    </td>
                    <td className="px-4 py-3">
                      <ActionMenu
                        items={[
                          {
                            key: 'edit',
                            label: 'Edit',
                            icon: Pencil,
                            tone: 'primary',
                            hidden: !can('designations.edit'),
                            onClick: () => openEdit(row),
                          },
                          {
                            key: 'permissions',
                            label: 'Permissions',
                            icon: Shield,
                            tone: 'primary',
                            hidden: !can('designations.permissions'),
                            onClick: () => openPermissions(row),
                          },
                          {
                            key: 'delete',
                            label: 'Delete',
                            icon: Trash2,
                            tone: 'danger',
                            hidden: !can('designations.delete'),
                            onClick: () => setDeleteTarget(row),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Designation' : 'Add Designation'}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Name" required>
            <input
              className="form-input"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Operations Manager"
            />
          </FormField>
          <FormField label="Department" required>
            <select
              className="form-input"
              value={form.department}
              onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
            >
              <option value="">Select department</option>
              {departments.map((d) => (
                <option key={d._id || d.id} value={d._id || d.id}>{d.name}</option>
              ))}
            </select>
          </FormField>
        </div>
      </Modal>

      <Modal
        open={permOpen}
        onClose={() => !permSaving && setPermOpen(false)}
        title={`Permissions — ${permTarget?.name || ''}`}
        size="xl"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={permSaving}
              onClick={() => setPermOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={permSaving || permLoading}
              onClick={savePermissions}
            >
              {permSaving ? 'Saving…' : 'Save permissions'}
            </button>
          </>
        }
      >
        <p className="text-[12px] text-text-secondary mb-4">
          Employees with this designation inherit these permissions. You can still grant or deny
          extras on a specific employee.
        </p>
        {permLoading ? (
          <p className="text-[13px] text-text-secondary py-6 text-center">Loading catalog…</p>
        ) : (
          <PermissionMatrix
            mode="template"
            groups={permGroups}
            selectedKeys={permKeys}
            onChangeSelected={setPermKeys}
            disabled={permSaving}
          />
        )}
      </Modal>

      <ConfirmationDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Designation"
        message={`Delete "${deleteTarget?.name}"?`}
        onConfirm={async () => {
          try {
            await deleteDesignation(deleteTarget._id || deleteTarget.id)
            addToast('Designation deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
