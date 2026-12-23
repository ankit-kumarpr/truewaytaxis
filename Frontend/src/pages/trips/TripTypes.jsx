import { useCallback, useEffect, useState } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import StatusToggle from '../../components/ui/StatusToggle'
import ActionMenu from '../../components/ui/ActionMenu'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import EmptyState from '../../components/ui/EmptyState'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import Pagination from '../../components/ui/Pagination'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listTripTypes,
  createTripType,
  updateTripType,
  deleteTripType,
  changeTripTypeStatus,
} from '../../api/tripTypes'

export default function TripTypes() {
  const { can } = useAuth()
  const { addToast } = useToast()
  const { page, search, limit, searchInput, setSearchInput, setPage } = useListQuery({ defaultLimit: 10 })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ name: '', description: '', requiresEndDate: false })
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search

      const json = await listTripTypes(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })

      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load trip types', 'error')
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
    setForm({ name: '', description: '', requiresEndDate: false })
    setModalOpen(true)
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm({
      name: row.name || '',
      description: row.description || '',
      requiresEndDate: Boolean(row.requiresEndDate),
    })
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      addToast('Trip type name is required', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        requiresEndDate: Boolean(form.requiresEndDate),
      }
      if (editing) {
        await updateTripType(editing._id || editing.id, payload)
        addToast('Trip type updated', 'success')
      } else {
        await createTripType(payload)
        addToast('Trip type created', 'success')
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
        title="Trip Types"
        subtitle="Master list for trip kinds (Local, Outstation, Airport, etc.)."
        actions={
          can('trip_types.create') ? (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={15} /> Add Trip Type
            </button>
          ) : null
        }
      />

      <div className="mb-4 max-w-sm">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search trip types..."
        />
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={search ? 'No matches' : 'No trip types'}
            description={
              search
                ? `No trip types found for “${search}”.`
                : 'Create your first trip type.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Name', 'Description', 'End date', 'Status', 'Actions'].map((h) => (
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
                    <td className="px-4 py-3 text-[13px] font-medium text-primary">{row.name}</td>
                    <td className="px-4 py-3 text-[12px] text-text-secondary max-w-xs truncate">
                      {row.description || '—'}
                    </td>
                    <td className="px-4 py-3">
                      {row.requiresEndDate ? (
                        <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
                          Required
                        </span>
                      ) : (
                        <span className="text-[12px] text-text-secondary">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusToggle
                        status={row.status || 'ACTIVE'}
                        disabled={!can('trip_types.status')}
                        onChange={async (next) => {
                          try {
                            await changeTripTypeStatus(row._id || row.id, next)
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
                            key: 'edit',
                            label: 'Edit',
                            icon: Pencil,
                            tone: 'primary',
                            hidden: !can('trip_types.edit'),
                            onClick: () => openEdit(row),
                          },
                          {
                            key: 'delete',
                            label: 'Delete',
                            icon: Trash2,
                            tone: 'danger',
                            hidden: !can('trip_types.delete'),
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
        title={editing ? 'Edit Trip Type' : 'Add Trip Type'}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Trip type name" required>
            <input
              className="form-input"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Local, Outstation, Airport"
            />
          </FormField>
          <FormField label="Description (optional)">
            <textarea
              className="form-input min-h-[80px]"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Optional note"
            />
          </FormField>
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-border text-primary"
              checked={Boolean(form.requiresEndDate)}
              onChange={(e) => setForm((f) => ({ ...f, requiresEndDate: e.target.checked }))}
            />
            <span>
              <span className="block text-[13px] font-medium text-text">Requires end date (multi-day)</span>
              <span className="block text-[11px] text-text-secondary mt-0.5">
                Lead form will ask for travel end date when this type is selected.
              </span>
            </span>
          </label>
        </div>
      </Modal>

      <ConfirmationDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Trip Type"
        message={`Delete "${deleteTarget?.name}"?`}
        onConfirm={async () => {
          try {
            await deleteTripType(deleteTarget._id || deleteTarget.id)
            addToast('Trip type deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
