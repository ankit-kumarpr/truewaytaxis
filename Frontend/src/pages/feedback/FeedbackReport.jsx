import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import FormField from '../../components/ui/FormField'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import ActionMenu from '../../components/ui/ActionMenu'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import Modal from '../../components/ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listFeedback,
  getFeedbackSummary,
  listFeedbackTypes,
  lookupFeedbackLead,
  createFeedback,
  updateLeadFeedback,
  deleteLeadFeedback,
} from '../../api/feedback'
import { formatDate } from '../../utils/format'

const todayInput = (value) => {
  if (!value) {
    const date = new Date()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10)
}

const emptyCreate = () => ({
  leadId: '',
  feedbackType: '',
  rating: '5',
  feedbackDate: todayInput(),
  comment: '',
})

export default function FeedbackReport() {
  const { can } = useAuth()
  const { addToast } = useToast()
  const canManage = can('leads.feedback') || can('leads.edit')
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
  } = useListQuery({
    defaultLimit: 10,
    filterKeys: ['feedbackType', 'rating', 'dateFrom', 'dateTo', 'leadId'],
  })

  const [rows, setRows] = useState([])
  const [types, setTypes] = useState([])
  const [summary, setSummary] = useState({ total: 0, averageRating: 0, byType: [], byRating: [] })
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ feedbackType: '', rating: '5', feedbackDate: '', comment: '' })
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState(emptyCreate)
  const [matchedLead, setMatchedLead] = useState(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const queryParams = useCallback(() => {
    const params = { page, limit }
    if (search) params.search = search
    if (filters.feedbackType) params.feedbackType = filters.feedbackType
    if (filters.rating) params.rating = filters.rating
    if (filters.dateFrom) params.dateFrom = filters.dateFrom
    if (filters.dateTo) params.dateTo = filters.dateTo
    if (filters.leadId) params.leadId = filters.leadId
    return params
  }, [page, limit, search, filters.feedbackType, filters.rating, filters.dateFrom, filters.dateTo, filters.leadId])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = queryParams()
      const summaryParams = { ...params }
      delete summaryParams.page
      delete summaryParams.limit
      const [listJson, summaryJson] = await Promise.all([
        listFeedback(params),
        getFeedbackSummary(summaryParams),
      ])
      setRows(Array.isArray(listJson.data) ? listJson.data : [])
      setSummary(summaryJson.data || { total: 0, averageRating: 0, byType: [], byRating: [] })
      setPagination({
        total: listJson.pagination?.total ?? 0,
        pages: Math.max(1, listJson.pagination?.pages ?? 1),
        limit: listJson.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, listJson.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load feedback', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [queryParams, limit, page, setPage, addToast])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    listFeedbackTypes({ page: 1, limit: 100 })
      .then((json) => setTypes(Array.isArray(json.data) ? json.data : []))
      .catch(() => setTypes([]))
  }, [])

  const activeTypes = types.filter((type) => type.status !== 'INACTIVE')

  const openCreate = () => {
    setCreateForm({
      ...emptyCreate(),
      feedbackType: activeTypes[0]?._id || activeTypes[0]?.id || '',
    })
    setMatchedLead(null)
    setCreateOpen(true)
  }

  const findLead = async () => {
    const leadId = createForm.leadId.trim()
    if (!leadId) {
      addToast('Enter a lead ID', 'error')
      return
    }
    setLookingUp(true)
    setMatchedLead(null)
    try {
      const json = await lookupFeedbackLead(leadId)
      setMatchedLead(json.data || null)
    } catch (err) {
      addToast(err.message || 'Lead not found', 'error')
    } finally {
      setLookingUp(false)
    }
  }

  const submitCreate = async () => {
    if (!matchedLead?.uniqueId) {
      addToast('Find the lead ID first', 'error')
      return
    }
    if (!createForm.feedbackType) {
      addToast('Select a feedback type', 'error')
      return
    }
    setSubmitting(true)
    try {
      await createFeedback({
        leadId: matchedLead.uniqueId,
        feedbackType: createForm.feedbackType,
        rating: Number(createForm.rating),
        feedbackDate: createForm.feedbackDate,
        comment: createForm.comment.trim(),
      })
      addToast('Feedback submitted', 'success')
      setCreateOpen(false)
      setMatchedLead(null)
      load()
    } catch (err) {
      addToast(err.message || 'Submit failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const openEdit = (row) => {
    setEditing(row)
    setForm({
      feedbackType: row.feedbackType?.id || '',
      rating: String(row.rating || 5),
      feedbackDate: todayInput(row.feedbackDate),
      comment: row.comment || '',
    })
  }

  const saveEdit = async () => {
    setSaving(true)
    try {
      await updateLeadFeedback(editing.id, {
        feedbackType: form.feedbackType,
        rating: Number(form.rating),
        feedbackDate: form.feedbackDate,
        comment: form.comment.trim(),
      })
      addToast('Feedback updated', 'success')
      setEditing(null)
      load()
    } catch (err) {
      addToast(err.message || 'Update failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Complete Feedback"
        subtitle="Enter a lead ID to submit feedback, then review reports with date and type filters."
        actions={
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-secondary" onClick={load} title="Refresh">
              <RefreshCw size={14} />
            </button>
            {canManage ? (
              <button type="button" className="btn btn-primary" onClick={openCreate}>
                <Plus size={15} /> Add Feedback
              </button>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-text-secondary">Total feedback</p>
          <p className="text-[20px] font-semibold mt-1">{summary.total || 0}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-text-secondary">Average rating</p>
          <p className="text-[20px] font-semibold mt-1">{summary.averageRating || 0} / 5</p>
        </div>
        <div className="card p-4 col-span-2">
          <p className="text-[11px] uppercase tracking-wide text-text-secondary mb-2">By type</p>
          <div className="flex flex-wrap gap-2">
            {(summary.byType || []).length === 0 ? (
              <span className="text-[12px] text-text-secondary">No feedback in this filter.</span>
            ) : (
              summary.byType.map((item) => (
                <span key={item.feedbackTypeId} className="text-[12px] rounded-md bg-surface-muted px-2 py-1">
                  {item.name}: {item.total} · {item.averageRating}/5
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search lead, phone, ID, or comment…"
            className="flex-1 max-w-sm"
          />
          <FilterDropdown
            value={filters.feedbackType || 'All'}
            onChange={(value) => setFilter('feedbackType', value === 'All' ? '' : value)}
            options={[
              { value: 'All', label: 'All types' },
              ...types.map((type) => ({ value: type._id || type.id, label: type.name })),
            ]}
          />
          <FilterDropdown
            value={filters.rating || 'All'}
            onChange={(value) => setFilter('rating', value === 'All' ? '' : value)}
            options={[
              { value: 'All', label: 'All ratings' },
              { value: '5', label: '5 stars' },
              { value: '4', label: '4 stars' },
              { value: '3', label: '3 stars' },
              { value: '2', label: '2 stars' },
              { value: '1', label: '1 star' },
            ]}
          />
          {hasActiveFilters && (
            <button type="button" className="btn btn-secondary" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-w-3xl">
          <FormField label="From date" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.dateFrom || ''}
              onChange={(e) => setFilter('dateFrom', e.target.value)}
            />
          </FormField>
          <FormField label="To date" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.dateTo || ''}
              onChange={(e) => setFilter('dateTo', e.target.value)}
            />
          </FormField>
          <FormField label="Lead ID" className="!mb-0">
            <input
              className="form-input !py-1.5 text-[12px]"
              value={filters.leadId || ''}
              placeholder="TWLED0001"
              onChange={(e) => setFilter('leadId', e.target.value.trim().toUpperCase())}
            />
          </FormField>
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading feedback…</div>
        ) : rows.length === 0 ? (
          <EmptyState title="No feedback" description="Add feedback with a lead ID, or change the filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Date', 'Lead', 'Type', 'Rating', 'Comment', 'By', 'Actions'].map((heading) => (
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
                  <tr key={row.id} className="border-b border-border last:border-0 hover:bg-surface-muted">
                    <td className="px-4 py-3 text-[12px] text-text-secondary">{(page - 1) * limit + index + 1}</td>
                    <td className="px-4 py-3 text-[12px]">{formatDate(row.feedbackDate)}</td>
                    <td className="px-4 py-3 text-[13px]">
                      {row.lead?.code ? (
                        <Link to={`/leads/${row.lead.code}`} className="font-medium text-primary">
                          {row.lead.name || row.lead.uniqueId || row.lead.code}
                        </Link>
                      ) : (
                        '—'
                      )}
                      <div className="text-[11px] text-text-secondary">{row.lead?.uniqueId || row.lead?.phone || ''}</div>
                    </td>
                    <td className="px-4 py-3 text-[12px]">{row.feedbackType?.name || '—'}</td>
                    <td className="px-4 py-3 text-[13px] font-medium">{row.rating}/5</td>
                    <td className="px-4 py-3 text-[12px] text-text-secondary max-w-xs whitespace-pre-wrap">
                      {row.comment || '—'}
                    </td>
                    <td className="px-4 py-3 text-[12px]">{row.createdBy?.name || '—'}</td>
                    <td className="px-4 py-3">
                      <ActionMenu
                        items={[
                          {
                            key: 'edit',
                            label: 'Edit',
                            icon: Pencil,
                            tone: 'primary',
                            hidden: !canManage,
                            onClick: () => openEdit(row),
                          },
                          {
                            key: 'delete',
                            label: 'Delete',
                            icon: Trash2,
                            tone: 'danger',
                            hidden: !canManage,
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
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Feedback"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={submitting || !matchedLead} onClick={submitCreate}>
              {submitting ? 'Submitting…' : 'Submit Feedback'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Lead ID" required>
            <div className="flex gap-2">
              <input
                className="form-input"
                value={createForm.leadId}
                placeholder="TWLED0001"
                autoComplete="off"
                onChange={(e) => {
                  setMatchedLead(null)
                  setCreateForm((current) => ({ ...current, leadId: e.target.value }))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    findLead()
                  }
                }}
              />
              <button type="button" className="btn btn-secondary shrink-0" disabled={lookingUp} onClick={findLead}>
                {lookingUp ? 'Finding…' : 'Find'}
              </button>
            </div>
          </FormField>
          {matchedLead ? (
            <div className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-[13px]">
              <p className="font-medium">{matchedLead.name || 'Lead'}</p>
              <p className="text-[12px] text-text-secondary">
                {matchedLead.uniqueId}
                {matchedLead.phone ? ` · ${matchedLead.phone}` : ''}
              </p>
            </div>
          ) : (
            <p className="text-[12px] text-text-secondary">Enter the lead ID and find the lead before submitting.</p>
          )}
          <FormField label="Feedback type" required>
            <select
              className="form-input"
              value={createForm.feedbackType}
              onChange={(e) => setCreateForm((current) => ({ ...current, feedbackType: e.target.value }))}
            >
              <option value="">Select type</option>
              {activeTypes.map((type) => (
                <option key={type._id || type.id} value={type._id || type.id}>
                  {type.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Rating" required>
            <select
              className="form-input"
              value={createForm.rating}
              onChange={(e) => setCreateForm((current) => ({ ...current, rating: e.target.value }))}
            >
              {[5, 4, 3, 2, 1].map((rating) => (
                <option key={rating} value={rating}>
                  {rating}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Feedback date" required>
            <input
              type="date"
              className="form-input"
              value={createForm.feedbackDate}
              onChange={(e) => setCreateForm((current) => ({ ...current, feedbackDate: e.target.value }))}
            />
          </FormField>
          <FormField label="Comment">
            <textarea
              className="form-input min-h-[90px]"
              maxLength={2000}
              value={createForm.comment}
              onChange={(e) => setCreateForm((current) => ({ ...current, comment: e.target.value }))}
            />
          </FormField>
        </div>
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit Feedback"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={saveEdit}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Feedback type" required>
            <select
              className="form-input"
              value={form.feedbackType}
              onChange={(e) => setForm((current) => ({ ...current, feedbackType: e.target.value }))}
            >
              {types.map((type) => (
                <option key={type._id || type.id} value={type._id || type.id}>
                  {type.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Rating" required>
            <select
              className="form-input"
              value={form.rating}
              onChange={(e) => setForm((current) => ({ ...current, rating: e.target.value }))}
            >
              {[5, 4, 3, 2, 1].map((rating) => (
                <option key={rating} value={rating}>
                  {rating}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Feedback date" required>
            <input
              type="date"
              className="form-input"
              value={form.feedbackDate}
              onChange={(e) => setForm((current) => ({ ...current, feedbackDate: e.target.value }))}
            />
          </FormField>
          <FormField label="Comment">
            <textarea
              className="form-input min-h-[90px]"
              maxLength={2000}
              value={form.comment}
              onChange={(e) => setForm((current) => ({ ...current, comment: e.target.value }))}
            />
          </FormField>
        </div>
      </Modal>

      <ConfirmationDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Feedback"
        message="Delete this feedback entry?"
        onConfirm={async () => {
          try {
            await deleteLeadFeedback(deleteTarget.id)
            addToast('Feedback deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
