import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Eye, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusBadge from '../../components/ui/StatusBadge'
import ActionMenu from '../../components/ui/ActionMenu'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import FormField from '../../components/ui/FormField'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listCustomers,
  deleteCustomer,
  CUSTOMER_TYPES,
  CUSTOMER_STATUSES,
  exportCustomersExcel,
  exportCustomersPdf,
} from '../../api/customers'
import CustomerTypeBadge from '../../components/ui/CustomerTypeBadge'

export default function CustomersList() {
  const { can } = useAuth()
  const { addToast } = useToast()
  const navigate = useNavigate()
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
    filterKeys: ['status', 'customerType', 'createdFrom', 'createdTo'],
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [exportBusy, setExportBusy] = useState('')

  const buildFilterParams = useCallback(() => {
    const params = {}
    if (search) params.search = search
    if (filters.status) params.status = filters.status
    if (filters.customerType) params.customerType = filters.customerType
    if (filters.createdFrom) params.createdFrom = filters.createdFrom
    if (filters.createdTo) params.createdTo = filters.createdTo
    return params
  }, [
    search,
    filters.status,
    filters.customerType,
    filters.createdFrom,
    filters.createdTo,
  ])

  const handleExport = async (kind) => {
    if (!can('customers.view')) {
      addToast('No export permission', 'error')
      return
    }
    setExportBusy(kind)
    try {
      if (kind === 'excel') await exportCustomersExcel(buildFilterParams())
      else await exportCustomersPdf(buildFilterParams())
      addToast(kind === 'excel' ? 'Excel downloaded' : 'PDF downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExportBusy('')
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.status) params.status = filters.status
      if (filters.customerType) params.customerType = filters.customerType
      if (filters.createdFrom) params.createdFrom = filters.createdFrom
      if (filters.createdTo) params.createdTo = filters.createdTo

      const json = await listCustomers(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load customers', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [
    page,
    search,
    limit,
    filters.status,
    filters.customerType,
    filters.createdFrom,
    filters.createdTo,
    setPage,
    addToast,
  ])

  useEffect(() => {
    load()
  }, [load])

  const statusOptions = [
    { value: 'All', label: 'All statuses' },
    ...CUSTOMER_STATUSES.map((s) => ({ value: s.value, label: s.label })),
  ]
  const typeOptions = [
    { value: 'All', label: 'All types' },
    ...CUSTOMER_TYPES.map((t) => ({ value: t.value, label: t.label })),
  ]

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle="Verified, B2B and unverified customers — separate from leads."
        actions={
          <div className="flex gap-2 flex-wrap">
            {can('customers.view') ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={Boolean(exportBusy)}
                  onClick={() => handleExport('excel')}
                >
                  <Download size={14} /> {exportBusy === 'excel' ? '…' : 'Excel'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={Boolean(exportBusy)}
                  onClick={() => handleExport('pdf')}
                >
                  <FileText size={14} /> {exportBusy === 'pdf' ? '…' : 'PDF'}
                </button>
              </>
            ) : null}
            {can('customers.create') ? (
              <button type="button" className="btn btn-primary" onClick={() => navigate('/customers/new')}>
                <Plus size={15} /> Add Customer
              </button>
            ) : null}
          </div>
        }
      />

      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search ID, name, phone, email, city…"
            className="flex-1 max-w-sm"
          />
          <FilterDropdown
            value={filters.status || 'All'}
            onChange={(v) => setFilter('status', v === 'All' ? '' : v)}
            options={statusOptions}
          />
          <FilterDropdown
            value={filters.customerType || 'All'}
            onChange={(v) => setFilter('customerType', v === 'All' ? '' : v)}
            options={typeOptions}
          />
          {hasActiveFilters && (
            <button type="button" className="btn btn-secondary" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <FormField label="Created from">
            <input
              type="date"
              className="form-input"
              value={filters.createdFrom || ''}
              onChange={(e) => setFilter('createdFrom', e.target.value)}
            />
          </FormField>
          <FormField label="Created to">
            <input
              type="date"
              className="form-input"
              value={filters.createdTo || ''}
              onChange={(e) => setFilter('createdTo', e.target.value)}
            />
          </FormField>
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No customers"
            description="Convert a lead or create a customer."
            action={
              can('customers.create') ? (
                <button type="button" className="btn btn-primary" onClick={() => navigate('/customers/new')}>
                  <Plus size={15} /> Add Customer
                </button>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[960px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[11px] uppercase tracking-wide text-text-secondary">
                  <th className="px-4 py-3 font-medium">Sr. No.</th>
                  <th className="px-4 py-3 font-medium">Customer ID</th>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Phone</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">City</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium w-12" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, index) => (
                  <tr key={r.code} className="border-b border-border last:border-0 hover:bg-surface-muted/50">
                    <td className="px-4 py-3 text-[12px] text-text-secondary">
                      {(page - 1) * limit + index + 1}
                    </td>
                    <td className="px-4 py-3 text-[12px] font-semibold tracking-wide text-primary">
                      <Link to={`/customers/${r.code}`}>{r.uniqueId || '—'}</Link>
                    </td>
                    <td className="px-4 py-3">
                      <Link to={`/customers/${r.code}`} className="font-medium text-[13px] text-primary">
                        {r.name}
                      </Link>
                      {r.email ? (
                        <p className="text-[11px] text-text-secondary truncate max-w-[180px]">{r.email}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-[12px] font-medium">{r.phone}</td>
                    <td className="px-4 py-3">
                      <CustomerTypeBadge type={r.customerType} />
                    </td>
                    <td className="px-4 py-3 text-[12px] text-text-secondary">{r.city || '—'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3">
                      <ActionMenu
                        items={[
                          {
                            key: 'view',
                            label: 'View',
                            icon: Eye,
                            onClick: () => navigate(`/customers/${r.code}`),
                          },
                          {
                            key: 'edit',
                            label: 'Edit',
                            icon: Pencil,
                            tone: 'primary',
                            hidden: !can('customers.edit'),
                            onClick: () => navigate(`/customers/${r.code}/edit`),
                          },
                          {
                            key: 'delete',
                            label: 'Delete',
                            icon: Trash2,
                            tone: 'danger',
                            hidden: !can('customers.delete'),
                            onClick: () => setDeleteTarget(r),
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

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        title="Delete customer?"
        message={deleteTarget ? `Remove ${deleteTarget.name}${deleteTarget.uniqueId ? ` (${deleteTarget.uniqueId})` : ''}?` : ''}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteCustomer(deleteTarget.code)
            addToast('Customer deleted', 'success')
            setDeleteTarget(null)
            load()
          } catch (err) {
            addToast(err.message || 'Delete failed', 'error')
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}
