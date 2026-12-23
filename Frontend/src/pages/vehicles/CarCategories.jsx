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
  listCarCategories,
  createCarCategory,
  updateCarCategory,
  deleteCarCategory,
  changeCarCategoryStatus,
} from '../../api/carCategories'

export default function CarCategories() {
  const { can } = useAuth()
  const { addToast } = useToast()
  const { page, search, limit, searchInput, setSearchInput, setPage } = useListQuery({ defaultLimit: 10 })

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

      const json = await listCarCategories(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })

      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load car categories', 'error')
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
      addToast('Category name is required', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
      }
      if (editing) {
        await updateCarCategory(editing._id || editing.id, payload)
        addToast('Car category updated', 'success')
      } else {
        await createCarCategory(payload)
        addToast('Car category created', 'success')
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
        title="Car Categories"
        subtitle="Vehicle categories for your fleet (Sedan, SUV, Innova, etc.)."
        actions={
          can('car_categories.create') ? (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={15} /> Add Category
            </button>
          ) : null
        }
      />

      <div className="mb-4 max-w-sm">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search categories..."
        />
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={search ? 'No matches' : 'No car categories'}
            description={
              search
                ? `No categories found for “${search}”.`
                : 'Create your first car category.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Name', 'Description', 'Status', 'Actions'].map((h) => (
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
                      <StatusToggle
                        status={row.status || 'ACTIVE'}
                        disabled={!can('car_categories.status')}
                        onChange={async (next) => {
                          try {
                            await changeCarCategoryStatus(row._id || row.id, next)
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
                            hidden: !can('car_categories.edit'),
                            onClick: () => openEdit(row),
                          },
                          {
                            key: 'delete',
                            label: 'Delete',
                            icon: Trash2,
                            tone: 'danger',
                            hidden: !can('car_categories.delete'),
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
        title={editing ? 'Edit Car Category' : 'Add Car Category'}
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
          <FormField label="Category name" required>
            <input
              className="form-input"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Sedan, SUV, Innova"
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
        </div>
      </Modal>

      <ConfirmationDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Car Category"
        message={`Delete "${deleteTarget?.name}"?`}
        onConfirm={async () => {
          try {
            await deleteCarCategory(deleteTarget._id || deleteTarget.id)
            addToast('Car category deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
