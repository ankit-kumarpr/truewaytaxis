import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, FileText, RefreshCw } from 'lucide-react'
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
  listPaymentDetails,
  exportPaymentDetailsExcel,
  exportPaymentDetailsPdf,
} from '../../api/accounts'
import { PAYMENT_METHOD_OPTIONS } from '../../api/payments'
import { formatCurrency, formatTravelRange } from '../../utils/format'

const CHANNEL_OPTIONS = [
  { value: 'online', label: 'Online only' },
  { value: 'cash', label: 'Cash only' },
  { value: 'all', label: 'All methods' },
]

const COLLECTION_OPTIONS = [
  { value: '', label: 'Full / Half — all' },
  { value: 'FULL', label: 'Full' },
  { value: 'HALF', label: 'Half' },
]

const CUSTOMER_TYPE_OPTIONS = [
  { value: '', label: 'All customer types' },
  { value: 'UNVERIFIED', label: 'Normal' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'B2B', label: 'B2B' },
]

const PAID_TO_FILTER = [
  { value: '', label: 'Paid to — all' },
  { value: 'COMPANY', label: 'Company' },
  { value: 'DRIVER', label: 'Driver' },
]

const emptySummary = {
  paymentCount: 0,
  bookingCount: 0,
  totalReceived: 0,
  driverPayable: 0,
  driverPaid: 0,
  driverOwed: 0,
  pendingTripCount: 0,
  paidTripCount: 0,
  partialTripCount: 0,
  companyCommission: 0,
  gstTotal: 0,
  tripTotal: 0,
  customerPending: 0,
}

function SummaryCard({ label, value, hint, accent }) {
  return (
    <div className="card p-4 min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-text-secondary">{label}</p>
      <p className={`text-[20px] font-semibold mt-1 tabular-nums ${accent || 'text-text'}`}>
        {value}
      </p>
      {hint ? <p className="text-[11px] text-text-secondary mt-1">{hint}</p> : null}
    </div>
  )
}

export default function PaymentDetails() {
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
    defaultLimit: 20,
    filterKeys: [
      'channel',
      'paymentMethod',
      'paidTo',
      'collectionType',
      'customerType',
      'driver',
      'dateFrom',
      'dateTo',
    ],
  })

  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(emptySummary)
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 20 })
  const [loading, setLoading] = useState(true)
  const [exportBusy, setExportBusy] = useState('')

  const {
    channel,
    paymentMethod,
    paidTo,
    collectionType,
    customerType,
    driver,
    dateFrom,
    dateTo,
  } = filters

  const queryParams = useMemo(() => {
    const params = {}
    if (search) params.search = search
    if (channel) params.channel = channel
    if (paymentMethod) params.paymentMethod = paymentMethod
    if (paidTo) params.paidTo = paidTo
    if (collectionType) params.collectionType = collectionType
    if (customerType) params.customerType = customerType
    if (driver) params.driver = driver
    if (dateFrom) params.dateFrom = dateFrom
    if (dateTo) params.dateTo = dateTo
    return params
  }, [
    search,
    channel,
    paymentMethod,
    paidTo,
    collectionType,
    customerType,
    driver,
    dateFrom,
    dateTo,
  ])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const json = await listPaymentDetails({ ...queryParams, page, limit })
        if (cancelled) return
        setRows(Array.isArray(json.data) ? json.data : [])
        setSummary(json.summary || emptySummary)
        const pages = Math.max(1, json.pagination?.pages ?? 1)
        setPagination({
          total: json.pagination?.total ?? 0,
          pages,
          limit: json.pagination?.limit ?? limit,
        })
        if (page > pages) setPage(pages)
      } catch (err) {
        if (cancelled) return
        addToast(err.message || 'Failed to load payment details', 'error')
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
  }, [queryParams, page, limit, setPage, addToast])

  const load = () => {
    // bump by resetting page to same value via reload of effect deps — use direct fetch
    setLoading(true)
    listPaymentDetails({ ...queryParams, page, limit })
      .then((json) => {
        setRows(Array.isArray(json.data) ? json.data : [])
        setSummary(json.summary || emptySummary)
        setPagination({
          total: json.pagination?.total ?? 0,
          pages: Math.max(1, json.pagination?.pages ?? 1),
          limit: json.pagination?.limit ?? limit,
        })
      })
      .catch((err) => {
        addToast(err.message || 'Failed to load payment details', 'error')
      })
      .finally(() => setLoading(false))
  }

  const handleExport = async (kind) => {
    if (!(can('accounts.export') || can('accounts.view'))) {
      addToast('No export permission', 'error')
      return
    }
    setExportBusy(kind)
    try {
      if (kind === 'excel') await exportPaymentDetailsExcel(queryParams)
      else await exportPaymentDetailsPdf(queryParams)
      addToast(kind === 'excel' ? 'Excel downloaded' : 'PDF downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExportBusy('')
    }
  }

  return (
    <div>
      <PageHeader
        title="Payment details"
        subtitle="Online (and filtered) payment entries with trip, driver, GST and commission."
        actions={
          <div className="flex gap-2 flex-wrap">
            <Link to="/accounts/complete-report" className="btn btn-secondary">
              Complete report
            </Link>
            <Link to="/accounts/driver-payments" className="btn btn-secondary">
              Driver payments
            </Link>
            <Link to="/accounts/add-payment" className="btn btn-primary">
              + Add payment
            </Link>
            <button type="button" className="btn btn-secondary" onClick={load} title="Refresh">
              <RefreshCw size={14} />
            </button>
            {(can('accounts.export') || can('accounts.view')) && (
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
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <SummaryCard
          label="Total payment received"
          value={formatCurrency(summary.totalReceived)}
          hint={`${summary.paymentCount} payments · ${summary.bookingCount} trips`}
          accent="text-primary"
        />
        <SummaryCard
          label="Company → Driver (pending)"
          value={formatCurrency(summary.driverPayable)}
          hint={`${summary.pendingTripCount + (summary.partialTripCount || 0)} trips left · Paid ${formatCurrency(summary.driverPaid || 0)}`}
          accent="text-danger"
        />
        <SummaryCard
          label="Company → Driver (paid)"
          value={formatCurrency(summary.driverPaid || 0)}
          hint={`${summary.paidTripCount || 0} trips cleared · Owed ${formatCurrency(summary.driverOwed || 0)}`}
          accent="text-emerald-700"
        />
        <SummaryCard
          label="Our commission"
          value={formatCurrency(summary.companyCommission)}
          hint={`Fare (ex-GST) − driver fare · GST ${formatCurrency(summary.gstTotal)} separate · Customer pending ${formatCurrency(summary.customerPending)}`}
          accent="text-emerald-700"
        />
      </div>

      <div className="card p-4 mb-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 flex-wrap">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Lead, customer, txn ID, driver…"
            className="flex-1 min-w-[200px] max-w-sm"
          />
          <FilterDropdown
            value={channel || 'online'}
            onChange={(v) => setFilter('channel', v)}
            options={CHANNEL_OPTIONS}
          />
          <FilterDropdown
            value={paymentMethod || ''}
            onChange={(v) => setFilter('paymentMethod', v)}
            options={[
              { value: '', label: 'All methods' },
              ...PAYMENT_METHOD_OPTIONS.map((m) => ({ value: m.value, label: m.label })),
            ]}
          />
          <FilterDropdown
            value={paidTo || ''}
            onChange={(v) => setFilter('paidTo', v)}
            options={PAID_TO_FILTER}
          />
          <FilterDropdown
            value={collectionType || ''}
            onChange={(v) => setFilter('collectionType', v)}
            options={COLLECTION_OPTIONS}
          />
          <FilterDropdown
            value={customerType || ''}
            onChange={(v) => setFilter('customerType', v)}
            options={CUSTOMER_TYPE_OPTIONS}
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3 flex-wrap items-end">
          <FormField label="From" className="!mb-0 w-[150px]">
            <input
              type="date"
              className="form-input"
              value={dateFrom || ''}
              onChange={(e) => setFilter('dateFrom', e.target.value)}
            />
          </FormField>
          <FormField label="To" className="!mb-0 w-[150px]">
            <input
              type="date"
              className="form-input"
              value={dateTo || ''}
              onChange={(e) => setFilter('dateTo', e.target.value)}
            />
          </FormField>
          <FormField label="Driver" className="!mb-0 w-[180px]">
            <input
              className="form-input"
              value={driver || ''}
              onChange={(e) => setFilter('driver', e.target.value)}
              placeholder="Name / id"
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
            title="No payment entries"
            description="Online payments in this date range will show here with full trip details."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[1200px]">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-secondary bg-surface-muted">
                  <th className="px-3 py-2.5 font-medium">Date / Txn</th>
                  <th className="px-3 py-2.5 font-medium">Lead / Customer</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Received</th>
                  <th className="px-3 py-2.5 font-medium">Mode</th>
                  <th className="px-3 py-2.5 font-medium">Full / Half</th>
                  <th className="px-3 py-2.5 font-medium">Trip fare</th>
                  <th className="px-3 py-2.5 font-medium">Paid / Pending</th>
                  <th className="px-3 py-2.5 font-medium">Commission</th>
                  <th className="px-3 py-2.5 font-medium">Driver / Payout</th>
                  <th className="px-3 py-2.5 font-medium">GST</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-border last:border-0 hover:bg-surface-muted/60 align-top">
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      <p className="font-medium">{r.paymentDate || '—'}</p>
                      <p className="text-[10px] text-text-secondary max-w-[140px] truncate" title={r.transactionReference}>
                        {r.transactionReference || '—'}
                      </p>
                      {r.travelDate ? (
                        <p className="text-[10px] text-text-secondary mt-0.5">
                          Travel {formatTravelRange(r.travelDate, r.travelEndDate)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] min-w-0">
                      {r.lead?.code ? (
                        <Link to={`/leads/${r.lead.code}`} className="text-primary font-medium">
                          {r.lead.uniqueId || r.lead.code}
                        </Link>
                      ) : (
                        <span>—</span>
                      )}
                      <p className="truncate max-w-[160px]" title={r.customerName}>
                        {r.customerName || '—'}
                      </p>
                      <p className="text-[10px] text-text-secondary">{r.customerPhone || ''}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <CustomerTypeBadge type={r.customerType || 'UNVERIFIED'} />
                    </td>
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      <p className="font-semibold tabular-nums">{formatCurrency(r.amount)}</p>
                      <p className="text-[10px] text-text-secondary">{r.paidTo || '—'}</p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">{r.paymentMethod || '—'}</td>
                    <td className="px-3 py-2.5 text-[12px]">
                      <p className="font-medium">{r.collectionType || 'FULL'}</p>
                      {r.collectionType === 'HALF' ? (
                        <p className="text-[10px] text-text-secondary">
                          Adv {r.advancePercent || 50}% · {formatCurrency(r.requiredAdvance)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      <p className="tabular-nums font-medium">{formatCurrency(r.tripTotal)}</p>
                      <p className="text-[10px] text-text-secondary">
                        w/o GST {formatCurrency(r.fareWithoutGst)}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      <p className="text-emerald-700 tabular-nums">{formatCurrency(r.customerPaid)}</p>
                      <p className="text-[10px] text-danger tabular-nums">
                        Pend {formatCurrency(r.customerPending)}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      <p className="tabular-nums font-medium">
                        {formatCurrency(
                          Math.max(
                            0,
                            (Number(r.fareWithoutGst) > 0
                              ? Number(r.fareWithoutGst)
                              : Math.max(
                                  0,
                                  (Number(r.tripTotal) || 0) - (Number(r.gstAmount) || 0)
                                )) -
                              (Number(r.driverPayout?.owed) ?? Number(r.driverShare) ?? 0)
                          )
                        )}
                      </p>
                      <p className="text-[10px] text-text-secondary">
                        Fare − driver · {r.paymentMode || '—'}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-[12px] min-w-0">
                      <p className="truncate max-w-[120px]" title={r.driver?.name || ''}>
                        {r.driver?.name || '—'}
                      </p>
                      <p className="text-[10px] text-text-secondary tabular-nums">
                        Share {formatCurrency(r.driverShare)}
                      </p>
                      {r.driverPayout ? (
                        <p className="text-[10px] mt-0.5">
                          <span
                            className={
                              r.driverPayout.status === 'PAID'
                                ? 'text-emerald-700 font-semibold'
                                : r.driverPayout.status === 'PARTIAL'
                                  ? 'text-amber-700'
                                  : 'text-danger'
                            }
                          >
                            {r.driverPayout.status === 'PAID'
                              ? 'Company→Driver PAID'
                              : r.driverPayout.status === 'PARTIAL'
                                ? 'Company→Driver PARTIAL'
                                : 'Company→Driver UNPAID'}
                            {r.driverPayout.locked ? ' · LOCK' : ''}
                          </span>
                          <span className="text-text-secondary block">
                            Paid {formatCurrency(r.driverPayout.paid)}
                            {r.driverPayout.pending > 0
                              ? ` · left ${formatCurrency(r.driverPayout.pending)}`
                              : ' · clear'}
                          </span>
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] whitespace-nowrap">
                      <p className="tabular-nums">{formatCurrency(r.gstAmount)}</p>
                      <p className="text-[10px] text-text-secondary">{r.gstPercent || 0}%</p>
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
