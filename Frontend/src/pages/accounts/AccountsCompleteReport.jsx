import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, RefreshCw } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import FormField from '../../components/ui/FormField'
import CustomerTypeBadge from '../../components/ui/CustomerTypeBadge'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listCompleteReport,
  exportCompleteReportExcel,
} from '../../api/accounts'
import { formatCurrency, formatTravelRange } from '../../utils/format'

const PAYMENT_STATUS_OPTIONS = [
  { value: '', label: 'Payment status — all' },
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
]

const PAYOUT_STATUS_OPTIONS = [
  { value: '', label: 'Driver payout — all' },
  { value: 'UNPAID', label: 'Driver unpaid' },
  { value: 'PARTIAL', label: 'Driver partial' },
  { value: 'PAID', label: 'Driver paid' },
]

const CUSTOMER_TYPE_OPTIONS = [
  { value: '', label: 'All customer types' },
  { value: 'UNVERIFIED', label: 'Normal' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'B2B', label: 'B2B' },
]

const emptySummary = {
  tripCount: 0,
  fareWithoutGst: 0,
  gstTotal: 0,
  fareWithGst: 0,
  customerPaid: 0,
  customerPending: 0,
  driverOwed: 0,
  driverPaid: 0,
  driverPending: 0,
  companyCommission: 0,
}

function money(n) {
  return formatCurrency(n)
}

function payoutClass(s) {
  const v = String(s || '').toUpperCase()
  if (v === 'PAID') return 'text-emerald-700 font-semibold'
  if (v === 'PARTIAL') return 'text-amber-700 font-semibold'
  return 'text-danger font-semibold'
}

export default function AccountsCompleteReport() {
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
  } = useListQuery({
    defaultLimit: 25,
    filterKeys: [
      'paymentStatus',
      'payoutStatus',
      'customerType',
      'dateFrom',
      'dateTo',
    ],
  })

  const { paymentStatus, payoutStatus, customerType, dateFrom, dateTo } = filters

  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(emptySummary)
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 25 })
  const [loading, setLoading] = useState(true)
  const [exportBusy, setExportBusy] = useState(false)

  const queryParams = useMemo(() => {
    const params = {}
    if (search) params.search = search
    if (paymentStatus) params.paymentStatus = paymentStatus
    if (payoutStatus) params.payoutStatus = payoutStatus
    if (customerType) params.customerType = customerType
    if (dateFrom) params.dateFrom = dateFrom
    if (dateTo) params.dateTo = dateTo
    return params
  }, [search, paymentStatus, payoutStatus, customerType, dateFrom, dateTo])

  const load = () => {
    setLoading(true)
    listCompleteReport({ ...queryParams, page, limit })
      .then((json) => {
        setRows(Array.isArray(json.data) ? json.data : [])
        setSummary({ ...emptySummary, ...(json.summary || {}) })
        const pages = Math.max(1, json.pagination?.pages ?? 1)
        setPagination({
          total: json.pagination?.total ?? 0,
          pages,
          limit: json.pagination?.limit ?? limit,
        })
        if (page > pages) setPage(pages)
      })
      .catch((err) => {
        addToast(err.message || 'Failed to load report', 'error')
        setRows([])
        setSummary(emptySummary)
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await listCompleteReport({ ...queryParams, page, limit })
        if (cancelled) return
        setRows(Array.isArray(json.data) ? json.data : [])
        setSummary({ ...emptySummary, ...(json.summary || {}) })
        const pages = Math.max(1, json.pagination?.pages ?? 1)
        setPagination({
          total: json.pagination?.total ?? 0,
          pages,
          limit: json.pagination?.limit ?? limit,
        })
        if (page > pages) setPage(pages)
      } catch (err) {
        if (cancelled) return
        addToast(err.message || 'Failed to load report', 'error')
        setRows([])
        setSummary(emptySummary)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [queryParams, page, limit, setPage, addToast])

  const handleExport = async () => {
    if (!(can('accounts.export') || can('accounts.view'))) {
      addToast('No export permission', 'error')
      return
    }
    setExportBusy(true)
    try {
      await exportCompleteReportExcel(queryParams)
      addToast('Excel downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExportBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Accounts complete report"
        subtitle="One row per lead/trip — fare, GST, customer payments, driver payout, commission. Nothing missing."
        actions={
          <div className="flex gap-2 flex-wrap">
            <Link to="/accounts/payment-details" className="btn btn-secondary">
              Payment details
            </Link>
            <Link to="/accounts/driver-payments" className="btn btn-secondary">
              Driver payments
            </Link>
            <button type="button" className="btn btn-secondary" onClick={load}>
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={exportBusy}
              onClick={handleExport}
            >
              <Download size={14} /> {exportBusy ? '…' : 'Excel'}
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        <div className="card p-3">
          <p className="text-[10px] uppercase text-text-secondary">Trips</p>
          <p className="text-[18px] font-semibold tabular-nums">{summary.tripCount}</p>
        </div>
        <div className="card p-3">
          <p className="text-[10px] uppercase text-text-secondary">Fare ex-GST</p>
          <p className="text-[18px] font-semibold tabular-nums">{money(summary.fareWithoutGst)}</p>
          <p className="text-[10px] text-text-secondary">GST {money(summary.gstTotal)}</p>
        </div>
        <div className="card p-3">
          <p className="text-[10px] uppercase text-text-secondary">Customer</p>
          <p className="text-[18px] font-semibold tabular-nums text-emerald-700">
            {money(summary.customerPaid)}
          </p>
          <p className="text-[10px] text-danger">Pending {money(summary.customerPending)}</p>
        </div>
        <div className="card p-3">
          <p className="text-[10px] uppercase text-text-secondary">Driver</p>
          <p className="text-[18px] font-semibold tabular-nums text-emerald-700">
            Paid {money(summary.driverPaid)}
          </p>
          <p className="text-[10px] text-danger">Left {money(summary.driverPending)}</p>
        </div>
        <div className="card p-3">
          <p className="text-[10px] uppercase text-text-secondary">Commission</p>
          <p className="text-[18px] font-semibold tabular-nums text-primary">
            {money(summary.companyCommission)}
          </p>
          <p className="text-[10px] text-text-secondary">Fare − driver</p>
        </div>
      </div>

      <div className="card p-4 mb-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 flex-wrap">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Lead, customer, phone, driver…"
            className="flex-1 min-w-[200px] max-w-sm"
          />
          <FilterDropdown
            value={paymentStatus || ''}
            onChange={(v) => setFilter('paymentStatus', v)}
            options={PAYMENT_STATUS_OPTIONS}
          />
          <FilterDropdown
            value={payoutStatus || ''}
            onChange={(v) => setFilter('payoutStatus', v)}
            options={PAYOUT_STATUS_OPTIONS}
          />
          <FilterDropdown
            value={customerType || ''}
            onChange={(v) => setFilter('customerType', v)}
            options={CUSTOMER_TYPE_OPTIONS}
          />
        </div>
        <div className="flex flex-wrap gap-3 items-end">
          <FormField label="Travel from" className="!mb-0 w-[150px]">
            <input
              type="date"
              className="form-input"
              value={dateFrom || ''}
              onChange={(e) => setFilter('dateFrom', e.target.value)}
            />
          </FormField>
          <FormField label="Travel to" className="!mb-0 w-[150px]">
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
            title="No trips in report"
            description="Bookings with fares will appear here once confirmed."
          />
        ) : (
          <div className="overflow-x-auto max-h-[70vh]">
            <table className="w-full text-left min-w-[2200px] text-[11px]">
              <thead className="sticky top-0 z-[2] bg-surface-muted">
                <tr className="border-b border-border text-[10px] uppercase tracking-wide text-text-secondary">
                  <th className="px-2 py-2 font-medium sticky left-0 bg-surface-muted z-[3] min-w-[110px]">
                    Lead
                  </th>
                  <th className="px-2 py-2 font-medium min-w-[130px]">Customer</th>
                  <th className="px-2 py-2 font-medium">Type</th>
                  <th className="px-2 py-2 font-medium">Lead status</th>
                  <th className="px-2 py-2 font-medium">Trip / Assign</th>
                  <th className="px-2 py-2 font-medium whitespace-nowrap">Travel</th>
                  <th className="px-2 py-2 font-medium min-w-[140px]">Route</th>
                  <th className="px-2 py-2 font-medium">Vehicle / type</th>
                  <th className="px-2 py-2 font-medium min-w-[110px]">Driver</th>
                  <th className="px-2 py-2 font-medium">Vendor</th>
                  <th className="px-2 py-2 font-medium">Quotation</th>
                  <th className="px-2 py-2 font-medium text-right">Fare ex-GST</th>
                  <th className="px-2 py-2 font-medium text-right">GST</th>
                  <th className="px-2 py-2 font-medium text-right">Total (w/ GST)</th>
                  <th className="px-2 py-2 font-medium">Pay mode</th>
                  <th className="px-2 py-2 font-medium">Full/Half</th>
                  <th className="px-2 py-2 font-medium">Cust. status</th>
                  <th className="px-2 py-2 font-medium text-right">Cust. paid</th>
                  <th className="px-2 py-2 font-medium text-right">Cust. pending</th>
                  <th className="px-2 py-2 font-medium text-right">Co. received</th>
                  <th className="px-2 py-2 font-medium text-right">Dr. received</th>
                  <th className="px-2 py-2 font-medium"># payments</th>
                  <th className="px-2 py-2 font-medium">Last cust. pay</th>
                  <th className="px-2 py-2 font-medium text-right">Driver fare</th>
                  <th className="px-2 py-2 font-medium text-right">Dr. paid</th>
                  <th className="px-2 py-2 font-medium text-right">Dr. pending</th>
                  <th className="px-2 py-2 font-medium">Dr. payout</th>
                  <th className="px-2 py-2 font-medium">Last payout</th>
                  <th className="px-2 py-2 font-medium text-right">Commission</th>
                  <th className="px-2 py-2 font-medium min-w-[100px]">Notes</th>
                  <th className="px-2 py-2 font-medium text-right sticky right-0 bg-surface-muted z-[3]">
                    Open
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-border last:border-0 hover:bg-surface-muted/70 align-top"
                  >
                    <td className="px-2 py-2 sticky left-0 bg-white z-[1]">
                      {r.leadCode ? (
                        <Link
                          to={`/leads/${r.leadCode}`}
                          className="text-primary font-semibold text-[12px]"
                        >
                          {r.leadUniqueId || r.leadCode}
                        </Link>
                      ) : (
                        <span className="font-semibold">{r.leadUniqueId || '—'}</span>
                      )}
                      <p className="text-[10px] text-text-secondary">{r.bookingUniqueId}</p>
                    </td>
                    <td className="px-2 py-2">
                      <p className="font-medium truncate max-w-[140px]" title={r.customerName}>
                        {r.customerName || '—'}
                      </p>
                      <p className="text-text-secondary">{r.customerPhone}</p>
                      {r.customerEmail ? (
                        <p className="text-text-secondary truncate max-w-[140px]">
                          {r.customerEmail}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2">
                      <CustomerTypeBadge type={r.customerType || 'UNVERIFIED'} size="sm" />
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{r.leadStatus || '—'}</td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      <p>{r.tripStatus || '—'}</p>
                      <p className="text-text-secondary">{r.assignmentStatus || '—'}</p>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {formatTravelRange(r.travelDate, r.travelEndDate)}
                      {r.pickupTime ? (
                        <p className="text-text-secondary">{r.pickupTime}</p>
                      ) : null}
                      <p className="text-text-secondary">{r.totalDays || 1}d</p>
                    </td>
                    <td className="px-2 py-2">
                      <p className="truncate max-w-[160px]" title={r.pickupAddress}>
                        {r.pickupAddress || '—'}
                      </p>
                      <p
                        className="text-text-secondary truncate max-w-[160px]"
                        title={r.dropAddress}
                      >
                        → {r.dropAddress || '—'}
                      </p>
                      <p className="text-text-secondary">{r.travelType || ''}</p>
                    </td>
                    <td className="px-2 py-2">
                      <p>{r.vehicleNumber || r.vehicleLabel || r.vehicleType || '—'}</p>
                      <p className="text-text-secondary">{r.vehicleType || ''}</p>
                    </td>
                    <td className="px-2 py-2">
                      <p className="font-medium">{r.driverName || '—'}</p>
                      <p className="text-text-secondary">{r.driverPhone || ''}</p>
                    </td>
                    <td className="px-2 py-2">{r.vendorName || '—'}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{r.quotationUniqueId || '—'}</td>
                    <td className="px-2 py-2 text-right tabular-nums font-medium">
                      {money(r.fareWithoutGst)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {money(r.gstAmount)}
                      <p className="text-text-secondary">{r.gstPercent || 0}%</p>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-semibold">
                      {money(r.tripTotal ?? r.fareWithGst)}
                    </td>
                    <td className="px-2 py-2">{r.paymentMode || '—'}</td>
                    <td className="px-2 py-2">
                      {r.collectionType || 'FULL'}
                      {r.collectionType === 'HALF' ? (
                        <p className="text-text-secondary">{r.advancePercent}%</p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{r.paymentStatus || '—'}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-emerald-700">
                      {money(r.customerPaid)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-danger">
                      {money(r.customerPending)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {money(r.companyReceived)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {money(r.driverReceived)}
                    </td>
                    <td className="px-2 py-2 text-center">
                      {r.paymentEntryCount || 0}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {r.lastCustomerPaymentDate || '—'}
                      <p className="text-text-secondary">{r.lastCustomerPaymentMethod || ''}</p>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-medium">
                      {money(
                        (Number(r.driverBaseFare) || 0) + (Number(r.driverExtras) || 0)
                      )}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-emerald-700">
                      {money(r.driverPayoutPaid)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-danger font-semibold">
                      {money(r.driverPayoutPending)}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      <span className={payoutClass(r.driverPayoutStatus)}>
                        {r.driverPayoutStatus || 'UNPAID'}
                      </span>
                      {r.driverPayoutLocked ? (
                        <span className="text-text-secondary"> · LOCK</span>
                      ) : null}
                      <p className="text-text-secondary">
                        {r.driverPayoutEntryCount || 0} entr
                        {(r.driverPayoutEntryCount || 0) === 1 ? 'y' : 'ies'}
                      </p>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {r.lastDriverPayoutDate || '—'}
                      <p className="text-text-secondary">{r.lastDriverPayoutMethod || ''}</p>
                      {r.lastDriverPayoutReference ? (
                        <p
                          className="text-text-secondary truncate max-w-[90px]"
                          title={r.lastDriverPayoutReference}
                        >
                          {r.lastDriverPayoutReference}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums font-semibold text-primary">
                      {money(r.companyCommission)}
                    </td>
                    <td className="px-2 py-2">
                      <p className="truncate max-w-[120px]" title={r.specialNotes || ''}>
                        {r.specialNotes || '—'}
                      </p>
                    </td>
                    <td className="px-2 py-2 text-right sticky right-0 bg-white z-[1]">
                      <div className="flex flex-col gap-1 items-end">
                        {r.leadCode ? (
                          <Link
                            to={`/leads/${r.leadCode}`}
                            className="btn btn-secondary btn-sm"
                          >
                            Lead
                          </Link>
                        ) : null}
                        <Link
                          to={`/accounts/driver-payout?q=${encodeURIComponent(
                            r.leadUniqueId || r.leadCode || r.customerPhone || ''
                          )}`}
                          className="btn btn-secondary btn-sm"
                        >
                          Payout
                        </Link>
                      </div>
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
