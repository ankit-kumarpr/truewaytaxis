import { useCallback, useEffect, useState } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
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
  listFeedbackTypes,
  createFeedbackType,
  updateFeedbackType,
  deleteFeedbackType,
  changeFeedbackTypeStatus,
} from '../../api/feedback'

export default function FeedbackTypes() {
  const { can } = useAuth()
  const { addToast } = useToast()
  const {
    page,
    search,
    limit,
    filters,
    searchInput,
    setSearchInput,
    setPage,
    setFilter,
    clearFilters,
    hasActiveFilters,
  } = useListQuery({ defaultLimit: 10, filterKeys: ['status'] })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ name: '', description: '' })
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.status) params.status = filters.status
      const json = await listFeedbackTypes(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load feedback types', 'error')
      setRows([])
      setPagination({ total: 0, pages: 1, limit })
    } finally {
      setLoading(false)
    }
  }, [page, search, limit, filters.status, addToast, setPage])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', description: '' })
    setModalOpen(true)
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm({ name: row.name || '', description: row.description || '' })
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      addToast('Feedback type name is required', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = { name: form.name.trim(), description: form.description.trim() }
      if (editing) {
        await updateFeedbackType(editing._id || editing.id, payload)
        addToast('Feedback type updated', 'success')
      } else {
        await createFeedbackType(payload)
        addToast('Feedback type created', 'success')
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
        title="Feedback Types"
        subtitle="Create the feedback kinds used when a lead is reviewed. Three defaults are ready: Customer, Driver, and Service."
        actions={
          can('feedback_types.create') ? (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={15} /> Add Feedback Type
            </button>
          ) : null
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search feedback types..."
          className="flex-1 max-w-sm"
        />
        <FilterDropdown
          value={filters.status || 'All'}
          onChange={(value) => setFilter('status', value === 'All' ? '' : value)}
          options={[
            { value: 'All', label: 'All statuses' },
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
        />
        {hasActiveFilters && (
          <button type="button" className="btn btn-secondary" onClick={clearFilters}>
            Clear
          </button>
        )}
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={search || filters.status ? 'No matches' : 'No feedback types'}
            description="Create a feedback type before submitting lead feedback."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Name', 'Description', 'Status', 'Actions'].map((heading) => (
                    <th
                      key={heading}
                      className="px-4 py-2.5 text-left text-[11px] font-semibold text-text-secondary uppercase tracking-wide"
                    >
                      {heading}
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
                    <td className="px-4 py-3 text-[12px] text-text-secondary max-w-md">{row.description || '—'}</td>
                    <td className="px-4 py-3">
                      <StatusToggle
                        status={row.status || 'ACTIVE'}
                        disabled={!can('feedback_types.status')}
                        onChange={async (next) => {
                          try {
                            await changeFeedbackTypeStatus(row._id || row.id, next)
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
                            hidden: !can('feedback_types.edit'),
                            onClick: () => openEdit(row),
                          },
                          {
                            key: 'delete',
                            label: 'Delete',
                            icon: Trash2,
                            tone: 'danger',
                            hidden: !can('feedback_types.delete'),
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
        title={editing ? 'Edit Feedback Type' : 'Add Feedback Type'}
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
          <FormField label="Feedback type name" required>
            <input
              className="form-input"
              value={form.name}
              maxLength={80}
              onChange={(e) => setForm((current) => ({ ...current, name: e.target.value }))}
              placeholder="e.g. Customer Feedback"
            />
          </FormField>
          <FormField label="Description (optional)">
            <textarea
              className="form-input min-h-[80px]"
              value={form.description}
              maxLength={300}
              onChange={(e) => setForm((current) => ({ ...current, description: e.target.value }))}
              placeholder="What this feedback covers"
            />
          </FormField>
        </div>
      </Modal>

      <ConfirmationDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Feedback Type"
        message={`Delete "${deleteTarget?.name}"? Types already used by feedback cannot be deleted.`}
        onConfirm={async () => {
          try {
            await deleteFeedbackType(deleteTarget._id || deleteTarget.id)
            addToast('Feedback type deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
