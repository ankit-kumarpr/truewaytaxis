import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, RefreshCw } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import FormField from '../../components/ui/FormField'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import { listDriverPayouts } from '../../api/accounts'
import { PAYMENT_METHOD_OPTIONS } from '../../api/payments'
import { formatCurrency, formatTravelRange } from '../../utils/format'

/** Main list modes */
const VIEW_TABS = [
  { value: 'all', label: 'All trips', view: 'trips', status: '' },
  { value: 'pending', label: 'Not paid / pending', view: 'trips', status: 'PENDING' },
  { value: 'paid', label: 'Paid to driver', view: 'trips', status: 'PAID' },
  { value: 'entries', label: 'Payment history', view: 'entries', status: '' },
]

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'UNPAID', label: 'Unpaid (₹0 paid)' },
  { value: 'PARTIAL', label: 'Partial' },
  { value: 'PAID', label: 'Fully paid' },
  { value: 'PENDING', label: 'Has pending balance' },
]

const LOCKED_OPTIONS = [
  { value: '', label: 'Lock — all' },
  { value: 'true', label: 'Locked' },
  { value: 'false', label: 'Unlocked' },
]

function statusClass(status) {
  const s = String(status || 'UNPAID').toUpperCase()
  if (s === 'PAID') return 'text-emerald-700 font-semibold'
  if (s === 'PARTIAL') return 'text-amber-700 font-semibold'
  return 'text-danger font-semibold'
}

const emptySummary = {
  entryCount: 0,
  tripCount: 0,
  amountSum: 0,
  driverPayable: 0,
  driverPaid: 0,
  driverOwed: 0,
  pendingTripCount: 0,
  paidTripCount: 0,
  partialTripCount: 0,
  pendingSum: 0,
  paidSum: 0,
}

export default function DriverPaymentList() {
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
    setFilters,
    clearFilters,
    hasActiveFilters,
  } = useListQuery({
    defaultLimit: 20,
    filterKeys: ['tab', 'status', 'method', 'locked', 'dateFrom', 'dateTo'],
  })

  const tab = filters.tab || 'all'
  const activeTab = VIEW_TABS.find((t) => t.value === tab) || VIEW_TABS[0]
  const { status: statusFilter, method, locked, dateFrom, dateTo } = filters

  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(emptySummary)
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 20 })
  const [loading, setLoading] = useState(true)

  const queryParams = useMemo(() => {
    const params = { view: activeTab.view }
    if (search) params.search = search

    // Tab sets a default status; dropdown can refine on "all" / entries
    if (activeTab.view === 'trips') {
      if (activeTab.status) params.status = activeTab.status
      else if (statusFilter) params.status = statusFilter
    } else if (statusFilter && ['UNPAID', 'PARTIAL', 'PAID'].includes(statusFilter)) {
      params.status = statusFilter
    }

    if (method && activeTab.view === 'entries') params.method = method
    if (locked) params.locked = locked
    if (dateFrom) params.dateFrom = dateFrom
    if (dateTo) params.dateTo = dateTo
    return params
  }, [search, activeTab, statusFilter, method, locked, dateFrom, dateTo])

  const applyResult = (json) => {
    setRows(Array.isArray(json.data) ? json.data : [])
    setSummary({ ...emptySummary, ...(json.summary || {}) })
    const pages = Math.max(1, json.pagination?.pages ?? 1)
    setPagination({
      total: json.pagination?.total ?? 0,
      pages,
      limit: json.pagination?.limit ?? limit,
    })
    if (page > pages) setPage(pages)
  }

  const load = () => {
    setLoading(true)
    listDriverPayouts({ ...queryParams, page, limit })
      .then(applyResult)
      .catch((err) => {
        addToast(err.message || 'Failed to load driver payments', 'error')
        setRows([])
        setSummary(emptySummary)
        setPagination({ total: 0, pages: 1, limit })
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await listDriverPayouts({ ...queryParams, page, limit })
        if (cancelled) return
        applyResult(json)
      } catch (err) {
        if (cancelled) return
        addToast(err.message || 'Failed to load driver payments', 'error')
        setRows([])
        setSummary(emptySummary)
        setPagination({ total: 0, pages: 1, limit })
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryParams, page, limit, setPage, addToast])

  const setTab = (value) => {
    setFilters({
      tab: value === 'all' ? '' : value,
      // Clear status when tab already implies paid/pending
      status: value === 'pending' || value === 'paid' ? '' : statusFilter,
    })
  }

  const isTrips = activeTab.view === 'trips'
  const pendingCount =
    (summary.pendingTripCount || 0) + (summary.partialTripCount || 0)

  return (
    <div>
      <PageHeader
        title="Driver payments"
        subtitle="See trips where company already paid the driver, and trips still pending — with filters."
        actions={
          <div className="flex gap-2 flex-wrap">
            <Link to="/accounts/driver-payout" className="btn btn-primary">
              + Record payout
            </Link>
            <Link to="/accounts/payment-details" className="btn btn-secondary">
              Payment details
            </Link>
            <button type="button" className="btn btn-secondary" onClick={load} title="Refresh">
              <RefreshCw size={14} />
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-text-secondary">
            Still to pay drivers
          </p>
          <p className="text-[20px] font-semibold mt-1 tabular-nums text-danger">
            {formatCurrency(summary.driverPayable || summary.pendingSum)}
          </p>
          <p className="text-[11px] text-text-secondary mt-1">{pendingCount} trips pending</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-text-secondary">
            Already paid to drivers
          </p>
          <p className="text-[20px] font-semibold mt-1 tabular-nums text-emerald-700">
            {formatCurrency(summary.driverPaid || summary.paidSum)}
          </p>
          <p className="text-[11px] text-text-secondary mt-1">
            {summary.paidTripCount || 0} trips fully paid
          </p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-text-secondary">Total driver fare</p>
          <p className="text-[20px] font-semibold mt-1 tabular-nums">
            {formatCurrency(summary.driverOwed)}
          </p>
          <p className="text-[11px] text-text-secondary mt-1">
            {summary.tripCount || 0} trips with driver fare
          </p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-text-secondary">Rows in list</p>
          <p className="text-[20px] font-semibold mt-1 tabular-nums">{pagination.total}</p>
          <p className="text-[11px] text-text-secondary mt-1">{activeTab.label}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {VIEW_TABS.map((t) => {
          const active = activeTab.value === t.value
          let countLabel = ''
          if (t.value === 'all') countLabel = ` (${summary.tripCount || 0})`
          if (t.value === 'pending') countLabel = ` (${pendingCount})`
          if (t.value === 'paid') countLabel = ` (${summary.paidTripCount || 0})`
          return (
            <button
              key={t.value}
              type="button"
              className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTab(t.value)}
            >
              {t.label}
              {countLabel}
            </button>
          )
        })}
      </div>

      <div className="card p-4 mb-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 flex-wrap">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Lead, customer, driver, UTR…"
            className="flex-1 min-w-[200px] max-w-sm"
          />
          {isTrips && activeTab.value === 'all' ? (
            <FilterDropdown
              value={statusFilter || ''}
              onChange={(v) => setFilter('status', v)}
              options={STATUS_FILTER_OPTIONS}
            />
          ) : null}
          {!isTrips ? (
            <>
              <FilterDropdown
                value={statusFilter || ''}
                onChange={(v) => setFilter('status', v)}
                options={[
                  { value: '', label: 'Trip status — all' },
                  { value: 'UNPAID', label: 'Unpaid trips' },
                  { value: 'PARTIAL', label: 'Partial trips' },
                  { value: 'PAID', label: 'Paid trips' },
                ]}
              />
              <FilterDropdown
                value={method || ''}
                onChange={(v) => setFilter('method', v)}
                options={[
                  { value: '', label: 'All modes' },
                  ...PAYMENT_METHOD_OPTIONS.map((m) => ({
                    value: m.value,
                    label: m.label,
                  })),
                ]}
              />
            </>
          ) : null}
          <FilterDropdown
            value={locked || ''}
            onChange={(v) => setFilter('locked', v)}
            options={LOCKED_OPTIONS}
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3 flex-wrap items-end">
          <FormField
            label={isTrips ? 'Travel from' : 'Payment from'}
            className="!mb-0 w-[150px]"
          >
            <input
              type="date"
              className="form-input"
              value={dateFrom || ''}
              onChange={(e) => setFilter('dateFrom', e.target.value)}
            />
          </FormField>
          <FormField label={isTrips ? 'Travel to' : 'Payment to'} className="!mb-0 w-[150px]">
            <input
              type="date"
              className="form-input"
              value={dateTo || ''}
              onChange={(e) => setFilter('dateTo', e.target.value)}
            />
          </FormField>
          {hasActiveFilters ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : !rows.length ? (
          <EmptyState
            title={
              activeTab.value === 'pending'
                ? 'No pending driver payments'
                : activeTab.value === 'paid'
                  ? 'No fully paid trips yet'
                  : activeTab.value === 'entries'
                    ? 'No payout entries yet'
                    : 'No trips with driver fare'
            }
            description={
              activeTab.value === 'entries'
                ? 'When you record Company → Driver payout, entries show here.'
                : 'Assign driver fare on trips, then record payout from Driver payout.'
            }
          />
        ) : isTrips ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[1040px]">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-secondary bg-surface-muted">
                  <th className="px-3 py-2.5 font-medium">Lead / Customer</th>
                  <th className="px-3 py-2.5 font-medium">Driver</th>
                  <th className="px-3 py-2.5 font-medium">Travel</th>
                  <th className="px-3 py-2.5 font-medium">Driver fare</th>
                  <th className="px-3 py-2.5 font-medium">Paid</th>
                  <th className="px-3 py-2.5 font-medium">Pending</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-border last:border-0 hover:bg-surface-muted/60 align-top"
                  >
                    <td className="px-3 py-2.5 text-[12px] min-w-0">
                      {r.leadCode ? (
                        <Link to={`/leads/${r.leadCode}`} className="text-primary font-medium">
                          {r.leadUniqueId || r.leadCode}
                        </Link>
                      ) : (
                        <span className="font-medium">{r.leadUniqueId || '—'}</span>
                      )}
                      <p className="truncate max-w-[160px]" title={r.customerName}>
                        {r.customerName || '—'}
                      </p>
                      <p className="text-[10px] text-text-secondary">{r.customerPhone || ''}</p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px]">
                      <p>{r.driverName || '—'}</p>
                      <p className="text-[10px] text-text-secondary">{r.driverPhone || ''}</p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      {formatTravelRange(r.travelDate, r.travelEndDate)}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] tabular-nums font-medium">
                      {formatCurrency(
                        (Number(r.baseFare) || 0) + (Number(r.extras) || 0)
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] tabular-nums text-emerald-700">
                      {formatCurrency(r.paidTotal)}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] tabular-nums text-danger font-semibold">
                      {formatCurrency(r.pending)}
                    </td>
                    <td className="px-3 py-2.5 text-[12px]">
                      <p className={statusClass(r.payoutStatus)}>
                        {r.payoutStatus === 'PAID'
                          ? 'PAID'
                          : r.payoutStatus === 'PARTIAL'
                            ? 'PARTIAL'
                            : 'UNPAID'}
                        {r.locked ? (
                          <span className="inline-flex items-center gap-0.5 ml-1 text-text-secondary">
                            <Lock size={10} /> LOCK
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[10px] text-text-secondary">
                        {r.entryCount || 0} payment
                        {(r.entryCount || 0) === 1 ? '' : 's'}
                        {r.lastPayoutAt ? ` · last ${r.lastPayoutAt}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        to={`/accounts/driver-payout?q=${encodeURIComponent(
                          r.leadUniqueId || r.leadCode || r.customerPhone || ''
                        )}`}
                        className="btn btn-secondary btn-sm"
                      >
                        {r.pending > 0 ? 'Pay' : 'Open'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[1100px]">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-secondary bg-surface-muted">
                  <th className="px-3 py-2.5 font-medium">Paid on</th>
                  <th className="px-3 py-2.5 font-medium">Lead / Customer</th>
                  <th className="px-3 py-2.5 font-medium">Driver</th>
                  <th className="px-3 py-2.5 font-medium">Amount paid</th>
                  <th className="px-3 py-2.5 font-medium">Mode / Ref</th>
                  <th className="px-3 py-2.5 font-medium">Trip status</th>
                  <th className="px-3 py-2.5 font-medium">Proof</th>
                  <th className="px-3 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-border last:border-0 hover:bg-surface-muted/60 align-top"
                  >
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      <p className="font-medium">{r.paymentDate || '—'}</p>
                      {r.travelDate ? (
                        <p className="text-[10px] text-text-secondary mt-0.5">
                          Travel {formatTravelRange(r.travelDate, r.travelEndDate)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] min-w-0">
                      {r.leadCode ? (
                        <Link to={`/leads/${r.leadCode}`} className="text-primary font-medium">
                          {r.leadUniqueId || r.leadCode}
                        </Link>
                      ) : (
                        <span className="font-medium">{r.leadUniqueId || '—'}</span>
                      )}
                      <p className="truncate max-w-[160px]" title={r.customerName}>
                        {r.customerName || '—'}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px]">
                      <p>{r.driverName || '—'}</p>
                      <p className="text-[10px] text-text-secondary">{r.driverPhone || ''}</p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px] font-semibold tabular-nums text-emerald-700">
                      {formatCurrency(r.amount)}
                    </td>
                    <td className="px-3 py-2.5 text-[12px]">
                      <p>{r.method || '—'}</p>
                      <p
                        className="text-[10px] text-text-secondary truncate max-w-[120px]"
                        title={r.reference}
                      >
                        {r.reference || '—'}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px]">
                      <p className={statusClass(r.payoutStatus)}>
                        {r.payoutStatus || 'UNPAID'}
                        {r.locked ? ' · LOCK' : ''}
                      </p>
                      <p className="text-[10px] text-text-secondary tabular-nums">
                        {formatCurrency(r.paidTotal)} / {formatCurrency(r.owed)}
                        {r.pending > 0 ? ` · left ${formatCurrency(r.pending)}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px]">
                      {r.proofUrl ? (
                        <a
                          href={r.proofUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary hover:underline"
                        >
                          View
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        to={`/accounts/driver-payout?q=${encodeURIComponent(
                          r.leadUniqueId || r.leadCode || r.customerPhone || ''
                        )}`}
                        className="btn btn-secondary btn-sm"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pagination.total > 0 ? (
          <Pagination
            page={page}
            totalPages={pagination.pages}
            total={pagination.total}
            pageSize={pagination.limit}
            onChange={setPage}
          />
        ) : null}
      </div>
    </div>
  )
}
