import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, Ban, RefreshCw } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusBadge from '../../components/ui/StatusBadge'
import ActionMenu from '../../components/ui/ActionMenu'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import FormField from '../../components/ui/FormField'
import Modal from '../../components/ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listAllPayments,
  voidPayment,
  PAID_TO_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
} from '../../api/payments'
import { formatCurrency, formatDate } from '../../utils/format'

export default function PaymentsList() {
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
    filterKeys: ['paidTo', 'paymentMethod', 'voided', 'driver', 'dateFrom', 'dateTo'],
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [voidTarget, setVoidTarget] = useState(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidBusy, setVoidBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.paidTo) params.paidTo = filters.paidTo
      if (filters.paymentMethod) params.paymentMethod = filters.paymentMethod
      if (filters.voided) params.voided = filters.voided
      if (filters.driver) params.driver = filters.driver
      if (filters.dateFrom) params.dateFrom = filters.dateFrom
      if (filters.dateTo) params.dateTo = filters.dateTo

      const json = await listAllPayments(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load payments', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [
    page,
    search,
    limit,
    filters.paidTo,
    filters.paymentMethod,
    filters.voided,
    filters.driver,
    filters.dateFrom,
    filters.dateTo,
    setPage,
    addToast,
  ])

  useEffect(() => {
    load()
  }, [load])

  const handleVoid = async () => {
    if (!voidTarget) return
    if (String(voidReason || '').trim().length < 3) {
      addToast('Void reason required', 'warning')
      return
    }
    setVoidBusy(true)
    try {
      await voidPayment(voidTarget.id, { reason: voidReason.trim() })
      addToast('Payment voided', 'success')
      setVoidTarget(null)
      setVoidReason('')
      load()
    } catch (err) {
      addToast(err.message || 'Void failed', 'error')
    } finally {
      setVoidBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Payments"
        subtitle="All payment records across leads — filter and void."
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
            placeholder="Search lead, booking, txn ref, driver…"
            className="flex-1 max-w-sm"
          />
          <FilterDropdown
            value={filters.paidTo || 'All'}
            onChange={(v) => setFilter('paidTo', v === 'All' ? '' : v)}
            options={[{ value: 'All', label: 'All paid to' }, ...PAID_TO_OPTIONS]}
          />
          <FilterDropdown
            value={filters.paymentMethod || 'All'}
            onChange={(v) => setFilter('paymentMethod', v === 'All' ? '' : v)}
            options={[{ value: 'All', label: 'All methods' }, ...PAYMENT_METHOD_OPTIONS]}
          />
          <FilterDropdown
            value={filters.voided || 'false'}
            onChange={(v) => setFilter('voided', v)}
            options={[
              { value: 'false', label: 'Active only' },
              { value: 'true', label: 'Voided only' },
              { value: '', label: 'All (incl. void)' },
            ]}
          />
          {hasActiveFilters && (
            <button type="button" className="btn btn-secondary" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-w-2xl">
          <FormField label="Driver" className="!mb-0">
            <input
              type="text"
              className="form-input !py-1.5 text-[12px]"
              placeholder="Name or ID"
              value={filters.driver || ''}
              onChange={(e) => setFilter('driver', e.target.value)}
            />
          </FormField>
          <FormField label="From" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.dateFrom || ''}
              onChange={(e) => setFilter('dateFrom', e.target.value)}
            />
          </FormField>
          <FormField label="To" className="!mb-0">
            <input
              type="date"
              className="form-input !py-1.5 text-[12px]"
              value={filters.dateTo || ''}
              onChange={(e) => setFilter('dateTo', e.target.value)}
            />
          </FormField>
        </div>
      </div>

      {loading ? (
        <div className="card p-10 text-center text-[13px] text-text-secondary">Loading payments…</div>
      ) : rows.length === 0 ? (
        <EmptyState title="No payments" description="Payments recorded on leads will appear here." />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left min-w-[1000px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[11px] uppercase text-text-secondary">
                  <th className="px-4 py-3 font-medium">Sr.</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Paid to</th>
                  <th className="px-4 py-3 font-medium">Driver / Vendor</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Ref</th>
                  <th className="px-4 py-3 font-medium">Lead</th>
                  <th className="px-4 py-3 font-medium">Booking</th>
                  <th className="px-4 py-3 font-medium">By</th>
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
                      key={r.id}
                      className="border-b border-border last:border-0 hover:bg-surface-muted/50"
                    >
                      <td className="px-4 py-3 text-[12px] text-text-secondary tabular-nums">
                        {srNo}
                      </td>
                      <td className="px-4 py-3 text-[12px]">{formatDate(r.paymentDate)}</td>
                      <td className="px-4 py-3 text-[13px] font-semibold">
                        {formatCurrency(r.amount)}
                      </td>
                      <td className="px-4 py-3 text-[12px]">{r.paidTo}</td>
                      <td className="px-4 py-3 text-[12px]">
                        {r.paidTo === 'DRIVER' || r.driverName || r.driver?.name ? (
                          <>
                            <p className="font-medium">
                              {r.driverName || r.driver?.name || '—'}
                            </p>
                            <p className="text-[11px] text-text-secondary">
                              {r.driverPhone || r.driver?.phone || ''}
                              {r.vendorName || r.vendor?.name
                                ? ` · ${r.vendorName || r.vendor?.name}`
                                : ''}
                            </p>
                          </>
                        ) : r.vendorName || r.vendor?.name ? (
                          <p className="text-text-secondary">{r.vendorName || r.vendor?.name}</p>
                        ) : (
                          <span className="text-text-secondary">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[12px]">{r.paymentMethod}</td>
                      <td className="px-4 py-3 text-[11px] text-text-secondary max-w-[120px] truncate">
                        {r.transactionReference || '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px]">
                        {leadCode ? (
                          <Link to={`/leads/${leadCode}?tab=booking`} className="text-primary font-medium">
                            {r.lead?.uniqueId || leadCode}
                          </Link>
                        ) : (
                          '—'
                        )}
                        <p className="text-[11px] text-text-secondary">{r.lead?.name || ''}</p>
                      </td>
                      <td className="px-4 py-3 text-[12px]">{r.booking?.uniqueId || '—'}</td>
                      <td className="px-4 py-3 text-[12px]">{r.recordedBy?.name || '—'}</td>
                      <td className="px-4 py-3">
                        {r.isVoid ? (
                          <StatusBadge status="VOID" />
                        ) : (
                          <span className="text-[11px] font-semibold text-emerald-700">Active</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <ActionMenu
                          items={[
                            {
                              key: 'open',
                              label: 'Open lead',
                              icon: Eye,
                              hidden: !leadCode,
                              onClick: () => navigate(`/leads/${leadCode}?tab=booking`),
                            },
                            {
                              key: 'void',
                              label: 'Void payment',
                              icon: Ban,
                              tone: 'danger',
                              hidden: r.isVoid || !can('leads.payments'),
                              onClick: () => {
                                setVoidReason('')
                                setVoidTarget(r)
                              },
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

      <Modal
        open={!!voidTarget}
        onClose={() => {
          if (!voidBusy) {
            setVoidTarget(null)
            setVoidReason('')
          }
        }}
        title="Void payment?"
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={voidBusy}
              onClick={() => {
                setVoidTarget(null)
                setVoidReason('')
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={voidBusy || String(voidReason || '').trim().length < 3}
              onClick={handleVoid}
            >
              {voidBusy ? 'Voiding…' : 'Void'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-text-secondary mb-3">
          {voidTarget
            ? `Void ${formatCurrency(voidTarget.amount)} (${voidTarget.paymentMethod})? This cannot be undone.`
            : ''}
        </p>
        <FormField label="Reason" required>
          <input
            className="form-input"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="Why is this payment being voided?"
            disabled={voidBusy}
          />
        </FormField>
      </Modal>
    </div>
  )
}
