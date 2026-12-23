import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, RefreshCw } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusBadge from '../../components/ui/StatusBadge'
import ActionMenu from '../../components/ui/ActionMenu'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import FormField from '../../components/ui/FormField'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import { listAllInvoices, INVOICE_STATUSES } from '../../api/invoices'
import { formatCurrency, formatDate, formatTravelRange } from '../../utils/format'

export default function InvoicesList() {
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
    filterKeys: ['status', 'dateFrom', 'dateTo', 'travelFrom', 'travelTo'],
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.status) params.status = filters.status
      if (filters.dateFrom) params.dateFrom = filters.dateFrom
      if (filters.dateTo) params.dateTo = filters.dateTo
      if (filters.travelFrom) params.travelFrom = filters.travelFrom
      if (filters.travelTo) params.travelTo = filters.travelTo

      const json = await listAllInvoices(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load invoices', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [
    page,
    search,
    limit,
    filters.status,
    filters.dateFrom,
    filters.dateTo,
    filters.travelFrom,
    filters.travelTo,
    setPage,
    addToast,
  ])

  useEffect(() => {
    load()
  }, [load])

  const statusOptions = [
    { value: 'All', label: 'All statuses' },
    ...INVOICE_STATUSES.map((s) => ({ value: s.value, label: s.label })),
  ]

  return (
    <div>
      <PageHeader
        title="Invoices"
        subtitle="All invoices across leads — search, filter, and open on the lead booking tab."
        actions={
          <button type="button" className="btn btn-secondary" onClick={load} title="Refresh">
            <RefreshCw size={14} />
          </button>
        }
      />

      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search ID, name, phone, booking…"
            className="flex-1 max-w-sm"
          />
          <FilterDropdown
            value={filters.status || 'All'}
            onChange={(v) => setFilter('status', v === 'All' ? '' : v)}
            options={statusOptions}
          />
          {hasActiveFilters && (
            <button type="button" className="btn btn-secondary" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-w-3xl">
          <FormField label="Invoice from" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.dateFrom || ''}
              onChange={(e) => setFilter('dateFrom', e.target.value)}
            />
          </FormField>
          <FormField label="Invoice to" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.dateTo || ''}
              onChange={(e) => setFilter('dateTo', e.target.value)}
            />
          </FormField>
          <FormField label="Travel from" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.travelFrom || ''}
              onChange={(e) => setFilter('travelFrom', e.target.value)}
            />
          </FormField>
          <FormField label="Travel to" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.travelTo || ''}
              onChange={(e) => setFilter('travelTo', e.target.value)}
            />
          </FormField>
        </div>
      </div>

      {loading ? (
        <div className="card p-10 text-center text-[13px] text-text-secondary">Loading invoices…</div>
      ) : rows.length === 0 ? (
        <EmptyState title="No invoices" description="Completed trips generate invoices on the lead booking tab." />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left min-w-[960px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[11px] uppercase text-text-secondary">
                  <th className="px-4 py-3 font-medium">Sr.</th>
                  <th className="px-4 py-3 font-medium">Invoice</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Lead</th>
                  <th className="px-4 py-3 font-medium">Booking</th>
                  <th className="px-4 py-3 font-medium">Travel</th>
                  <th className="px-4 py-3 font-medium">Total</th>
                  <th className="px-4 py-3 font-medium">Due</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium w-12" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, index) => {
                  const srNo = (page - 1) * (pagination.limit || limit) + index + 1
                  const leadCode = r.lead?.code
                  return (
                    <tr
                      key={r.id || r.code}
                      className="border-b border-border last:border-0 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 text-[12px] text-text-secondary tabular-nums">
                        {srNo}
                      </td>
                      <td className="px-4 py-3 text-[12px] font-semibold text-primary tracking-wide">
                        {leadCode ? (
                          <Link to={`/leads/${leadCode}?tab=booking`}>{r.uniqueId || '—'}</Link>
                        ) : (
                          r.uniqueId || '—'
                        )}
                        <p className="text-[11px] text-text-secondary font-normal">
                          {formatDate(r.invoiceDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[13px]">{r.customerName || '—'}</p>
                        <p className="text-[11px] text-text-secondary">{r.customerPhone || ''}</p>
                      </td>
                      <td className="px-4 py-3 text-[12px]">
                        {leadCode ? (
                          <Link to={`/leads/${leadCode}`} className="text-primary font-medium">
                            {r.lead?.uniqueId || leadCode}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-[12px]">
                        {r.bookingNo || r.booking?.uniqueId || '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px]">
                        <p>{formatTravelRange(r.travelDate, r.travelEndDate)}</p>
                        <p
                          className="text-[11px] text-text-secondary truncate max-w-[140px]"
                          title={`${r.pickupAddress || ''} → ${r.dropAddress || ''}`}
                        >
                          {r.pickupAddress || '—'} → {r.dropAddress || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[13px] font-semibold">
                        {formatCurrency(r.grandTotal)}
                      </td>
                      <td className="px-4 py-3 text-[12px]">{formatCurrency(r.amountDue)}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="px-4 py-3">
                        <ActionMenu
                          items={[
                            {
                              key: 'open',
                              label: 'Open on lead',
                              icon: Eye,
                              hidden: !leadCode,
                              onClick: () => navigate(`/leads/${leadCode}?tab=booking`),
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
          <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[12px] text-text-secondary">
              Showing {(page - 1) * (pagination.limit || limit) + 1} to{' '}
              {Math.min(page * (pagination.limit || limit), pagination.total)} of {pagination.total}
            </p>
            <Pagination page={page} pages={pagination.pages} onChange={setPage} />
          </div>
        </>
      )}
    </div>
  )
}
