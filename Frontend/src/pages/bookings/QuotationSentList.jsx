import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckCircle2, CreditCard, Eye, FileText, RefreshCw } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import StatusBadge from '../../components/ui/StatusBadge'
import ActionMenu from '../../components/ui/ActionMenu'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listLeads,
  listQuotations,
  acceptQuotation,
  saveFinalTrip,
  configurePayment,
  recordPayment,
  buildPaymentRecordFormData,
  confirmBooking,
  getRazorpayStatus,
  getPaymentQrStatus,
} from '../../api/leads'
import PaymentQrPanel from '../../components/ui/PaymentQrPanel'
import CustomerTypeBadge, { customerTypeLabel } from '../../components/ui/CustomerTypeBadge'
import { calcTotalDays, formatCurrency, formatDate, formatTravelRange } from '../../utils/format'

const PAYMENT_METHODS = ['RAZORPAY', 'UPI', 'BANK_TRANSFER', 'CASH', 'CARD', 'OTHER']

const defaultPayConfig = () => ({
  paymentMode: 'COMPANY',
  collectionType: 'FULL',
  advancePercent: 50,
  companyPercent: 50,
  driverPercent: 50,
})

export default function QuotationSentList() {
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
    filterKeys: ['travelDateFrom', 'travelDateTo'],
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [actionBusyCode, setActionBusyCode] = useState('')
  const [confirmTarget, setConfirmTarget] = useState(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [razorpayReady, setRazorpayReady] = useState(false)
  const [qrPayStatus, setQrPayStatus] = useState('')
  const [payConfig, setPayConfig] = useState(defaultPayConfig())
  const [payForm, setPayForm] = useState({
    amount: '',
    paidTo: 'COMPANY',
    paymentMethod: 'RAZORPAY',
    transactionReference: '',
  })
  const [acceptConfirm, setAcceptConfirm] = useState(null)

  const canAccept = can('leads.bookings_confirm') || can('leads.quotations') || can('leads.edit')
  const canConfirm = can('leads.bookings_confirm') || can('leads.edit')

  const bookingAmount = useMemo(() => {
    if (!confirmTarget) return 0
    return (
      Number(confirmTarget.acceptedQuotation?.grandTotal) ||
      Number(confirmTarget.quotationAmount) ||
      0
    )
  }, [confirmTarget])

  const requiredAdvancePreview = useMemo(() => {
    if (!(bookingAmount > 0)) return 0
    if (payConfig.paymentMode === 'BOTH') {
      return Math.round(((bookingAmount * (Number(payConfig.companyPercent) || 0)) / 100) * 100) / 100
    }
    if (payConfig.collectionType === 'HALF') {
      return (
        Math.round(((bookingAmount * (Number(payConfig.advancePercent) || 50)) / 100) * 100) / 100
      )
    }
    return bookingAmount
  }, [bookingAmount, payConfig])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit, status: 'QUOTATION_SENT,QUOTATION_ACCEPTED' }
      if (search) params.search = search
      if (filters.travelDateFrom) params.travelDateFrom = filters.travelDateFrom
      if (filters.travelDateTo) params.travelDateTo = filters.travelDateTo
      const json = await listLeads(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load quotation-sent leads', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [page, search, limit, filters.travelDateFrom, filters.travelDateTo, setPage, addToast])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    getRazorpayStatus('led_new')
      .then((j) => setRazorpayReady(Boolean(j.data?.configured)))
      .catch(() => setRazorpayReady(false))
  }, [])

  useEffect(() => {
    if (!confirmTarget) return
    setPayForm((f) => ({
      ...f,
      amount: requiredAdvancePreview > 0 ? String(requiredAdvancePreview) : '',
      paidTo: payConfig.paymentMode === 'DRIVER' ? 'DRIVER' : 'COMPANY',
    }))
  }, [confirmTarget, requiredAdvancePreview, payConfig.paymentMode])

  const resolveQuotationId = async (row) => {
    if (row.acceptedQuotation?.id) return row.acceptedQuotation.id
    if (row.latestQuotationId) return row.latestQuotationId
    const qJson = await listQuotations(row.code)
    const list = Array.isArray(qJson.data) ? qJson.data : []
    const pick =
      list.find((q) => q.isActiveAccepted || q.status === 'ACCEPTED') ||
      list.find((q) => ['SENT', 'VIEWED', 'DRAFT'].includes(q.status)) ||
      list[0]
    return pick?.id || pick?._id || null
  }

  const runAccept = async (row) => {
    setActionBusyCode(row.code)
    try {
      const qid = await resolveQuotationId(row)
      if (!qid) throw new Error('No quotation found to accept')
      await acceptQuotation(row.code, qid)
      addToast('Quotation accepted — you can confirm booking', 'success')
      load()
    } catch (err) {
      addToast(err.message || 'Accept failed', 'error')
    } finally {
      setActionBusyCode('')
      setAcceptConfirm(null)
    }
  }

  const openConfirmModal = async (row) => {
    setConfirmTarget(row)
    setQrPayStatus('')
    setPayConfig(defaultPayConfig())
    const total =
      Number(row.acceptedQuotation?.grandTotal) || Number(row.quotationAmount) || 0
    setPayForm({
      amount: total > 0 ? String(total) : '',
      paidTo: 'COMPANY',
      paymentMethod: 'RAZORPAY',
      transactionReference: '',
    })
    // Ensure accepted before opening confirm UI
    if (!row.acceptedQuotation?.id && !row.customerApproved) {
      try {
        const qid = await resolveQuotationId(row)
        if (qid) {
          await acceptQuotation(row.code, qid)
          addToast('Quotation accepted', 'success')
          setConfirmTarget((prev) =>
            prev
              ? {
                  ...prev,
                  acceptedQuotation: {
                    id: qid,
                    grandTotal: total,
                    status: 'ACCEPTED',
                  },
                  customerApproved: true,
                }
              : prev
          )
          load()
        }
      } catch (err) {
        addToast(err.message || 'Accept quotation first', 'error')
        setConfirmTarget(null)
      }
    }
  }

  const runConfirmBooking = async () => {
    if (!confirmTarget) return
    setConfirmBusy(true)
    const code = confirmTarget.code
    try {
      let qid =
        confirmTarget.acceptedQuotation?.id || (await resolveQuotationId(confirmTarget))
      if (!qid) throw new Error('Accept a quotation first')
      if (!confirmTarget.acceptedQuotation?.id) {
        await acceptQuotation(code, qid)
      }

      await saveFinalTrip(code, {
        locationsSameAsLead: true,
        travelDate: confirmTarget.travelDate
          ? String(confirmTarget.travelDate).slice(0, 10)
          : undefined,
        travelEndDate: confirmTarget.travelEndDate
          ? String(confirmTarget.travelEndDate).slice(0, 10)
          : undefined,
        pickupTime: confirmTarget.travelTime || '',
        travelType: confirmTarget.tripType?.name || '',
        vehicleType: confirmTarget.vehicleCategory?.name || '',
        totalDays: calcTotalDays(
          confirmTarget.travelDate,
          confirmTarget.travelEndDate,
          confirmTarget.totalDays || 1
        ),
        specialNotes: confirmTarget.remark || '',
      })

      await configurePayment(code, payConfig)

      const amt = Number(payForm.amount) || 0
      if (payForm.paymentMethod !== 'RAZORPAY' && amt > 0) {
        await recordPayment(
          code,
          buildPaymentRecordFormData({
            amount: amt,
            paidTo: payConfig.paymentMode === 'DRIVER' ? 'DRIVER' : 'COMPANY',
            paymentMethod: payForm.paymentMethod,
            transactionReference: payForm.transactionReference,
            notes: 'Advance at booking confirmation',
          })
        )
      }

      if (payForm.paymentMethod === 'RAZORPAY' && amt > 0) {
        const qrJson = await getPaymentQrStatus(code)
        const qrStatus = String(qrJson.data?.paymentRequest?.status || '').toUpperCase()
        setQrPayStatus(qrStatus)
        if (qrStatus !== 'PAID') {
          throw new Error('Wait until payment status is Paid, then confirm')
        }
      }

      await confirmBooking(code)
      addToast('Booking confirmed — moved to Unassigned', 'success')
      setConfirmTarget(null)
      navigate('/bookings/unassigned')
    } catch (err) {
      if (err.message === 'Razorpay checkout closed') {
        addToast('Razorpay closed — booking not confirmed', 'warning')
      } else {
        addToast(err.message || 'Confirm booking failed', 'error')
      }
    } finally {
      setConfirmBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Quotation sent"
        subtitle="Inquiries with quotation sent — accept, take payment, and confirm to Unassigned."
        actions={
          <button type="button" className="btn btn-secondary" onClick={load} title="Refresh">
            <RefreshCw size={14} />
          </button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4 flex-wrap items-end">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search ID, name, phone…"
          className="flex-1 min-w-[200px] max-w-sm"
        />
        <FormField label="Travel from" className="!mb-0 w-[150px]">
          <input
            type="date"
            className="form-input"
            value={filters.travelDateFrom || ''}
            onChange={(e) => setFilter('travelDateFrom', e.target.value)}
          />
        </FormField>
        <FormField label="Travel to" className="!mb-0 w-[150px]">
          <input
            type="date"
            className="form-input"
            value={filters.travelDateTo || ''}
            onChange={(e) => setFilter('travelDateTo', e.target.value)}
          />
        </FormField>
        {hasActiveFilters ? (
          <button type="button" className="btn btn-secondary" onClick={clearFilters}>
            Clear
          </button>
        ) : null}
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No quotation-sent leads"
            description="When a quotation is emailed/sent, the lead appears here for accept & confirm."
          />
        ) : (
          <div className="overflow-hidden">
            <table className="w-full text-left table-fixed">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[10px] uppercase tracking-wide text-text-secondary">
                  <th className="pl-3 pr-1 py-2 font-medium w-9">#</th>
                  <th className="px-2 py-2 font-medium w-[11%]">Lead</th>
                  <th className="px-2 py-2 font-medium w-[16%]">Customer</th>
                  <th className="px-2 py-2 font-medium w-[12%]">Travel</th>
                  <th className="px-2 py-2 font-medium w-[18%]">Route</th>
                  <th className="px-2 py-2 font-medium w-[12%]">Quote</th>
                  <th className="px-2 py-2 font-medium w-[10%]">Status</th>
                  <th className="px-1 py-2 font-medium w-[18%]" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, index) => {
                  const srNo = (page - 1) * (pagination.limit || limit) + index + 1
                  const becameCustomer = Boolean(r.convertedCustomer?.code || r.becameCustomer)
                  const customerTypeValue = String(
                    r.convertedCustomer?.customerType || ''
                  ).toUpperCase()
                  const typeLabel = customerTypeValue
                    ? customerTypeLabel(customerTypeValue)
                    : 'Normal'
                  const accepted = Boolean(
                    r.status === 'QUOTATION_ACCEPTED' ||
                      r.acceptedQuotation?.id ||
                      r.customerApproved
                  )
                  const quoteAmt =
                    r.acceptedQuotation?.grandTotal ?? r.quotationAmount ?? null

                  return (
                    <tr
                      key={r.code}
                      className="border-b border-border last:border-0 hover:bg-surface-muted/50"
                    >
                      <td className="pl-3 pr-1 py-2 text-[11px] text-text-secondary tabular-nums">
                        {srNo}
                      </td>
                      <td className="px-2 py-2 min-w-0">
                        <Link
                          to={`/leads/${r.code}?tab=quotations`}
                          className="text-[11px] font-semibold text-primary block truncate"
                          title={r.uniqueId || ''}
                        >
                          {r.uniqueId || '—'}
                        </Link>
                        {r.latestQuotationUniqueId ? (
                          <p className="text-[10px] text-text-secondary truncate">
                            {r.latestQuotationUniqueId}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 min-w-0">
                        <p className="text-[12px] font-medium truncate" title={r.name}>
                          {r.name}
                        </p>
                        <p className="text-[10px] text-text-secondary truncate">{r.phone || '—'}</p>
                        <CustomerTypeBadge
                          type={customerTypeValue || 'UNVERIFIED'}
                          label={typeLabel}
                          size="sm"
                          className="mt-0.5"
                          to={
                            becameCustomer && r.convertedCustomer?.code
                              ? `/customers/${r.convertedCustomer.code}`
                              : undefined
                          }
                        />
                      </td>
                      <td className="px-2 py-2 text-[11px] whitespace-nowrap">
                        <p title={formatTravelRange(r.travelDate, r.travelEndDate)}>
                          {formatTravelRange(r.travelDate, r.travelEndDate)}
                        </p>
                        {r.travelTime ? (
                          <p className="text-[10px] text-text-secondary">{r.travelTime}</p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 text-[11px] min-w-0">
                        <p className="truncate" title={r.pickupLocation}>
                          {r.pickupLocation || '—'}
                        </p>
                        <p className="truncate text-text-secondary" title={r.dropLocation}>
                          → {r.dropLocation || '—'}
                        </p>
                      </td>
                      <td className="px-2 py-2 text-[11px] min-w-0">
                        <p className="font-medium">
                          {quoteAmt != null ? formatCurrency(quoteAmt) : '—'}
                        </p>
                        <p className="text-[10px] text-text-secondary">
                          {accepted ? 'Accepted' : r.quotationStatus || 'Sent'}
                        </p>
                      </td>
                      <td className="px-2 py-2 overflow-hidden align-middle">
                        <StatusBadge
                          status={r.status}
                          className="!max-w-full !px-1.5 !text-[10px]"
                        />
                      </td>
                      <td className="px-1 py-2">
                        <div className="flex items-center gap-1 justify-end flex-wrap">
                          {!accepted && canAccept ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={actionBusyCode === r.code}
                              onClick={() => setAcceptConfirm(r)}
                            >
                              <CheckCircle2 size={13} /> Accept
                            </button>
                          ) : null}
                          {canConfirm ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={actionBusyCode === r.code}
                              onClick={() => openConfirmModal(r)}
                            >
                              <CreditCard size={13} /> Confirm
                            </button>
                          ) : null}
                          <ActionMenu
                            items={[
                              {
                                key: 'accept',
                                label: 'Accept quotation',
                                icon: CheckCircle2,
                                hidden: accepted || !canAccept,
                                onClick: () => setAcceptConfirm(r),
                              },
                              {
                                key: 'confirm',
                                label: 'Confirm booking',
                                icon: CreditCard,
                                tone: 'primary',
                                hidden: !canConfirm,
                                onClick: () => openConfirmModal(r),
                              },
                              {
                                key: 'quotations',
                                label: 'Open quotations',
                                icon: FileText,
                                onClick: () => navigate(`/leads/${r.code}?tab=quotations`),
                              },
                              {
                                key: 'booking',
                                label: 'Open booking tab',
                                icon: CreditCard,
                                onClick: () => navigate(`/leads/${r.code}?tab=booking`),
                              },
                              {
                                key: 'view',
                                label: 'View lead',
                                icon: Eye,
                                onClick: () => navigate(`/leads/${r.code}`),
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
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
        open={Boolean(acceptConfirm)}
        title="Accept quotation?"
        message={`Accept quotation for ${acceptConfirm?.uniqueId || acceptConfirm?.name || 'this lead'} and proceed to confirm booking.`}
        confirmLabel="Accept"
        danger={false}
        onConfirm={() => acceptConfirm && runAccept(acceptConfirm)}
        onClose={() => setAcceptConfirm(null)}
      />

      <Modal
        open={Boolean(confirmTarget)}
        onClose={() => !confirmBusy && setConfirmTarget(null)}
        title={`Confirm booking — ${confirmTarget?.uniqueId || ''}`}
        size="lg"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={confirmBusy}
              onClick={() => setConfirmTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                confirmBusy ||
                !(bookingAmount > 0) ||
                (payForm.paymentMethod === 'RAZORPAY' && qrPayStatus !== 'PAID')
              }
              onClick={runConfirmBooking}
            >
              {confirmBusy ? 'Confirming…' : 'Confirm booking'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[12px] text-text-secondary">
            {confirmTarget?.name}
            {confirmTarget?.phone ? ` · ${confirmTarget.phone}` : ''}
            {confirmTarget?.travelDate
              ? ` · ${formatTravelRange(confirmTarget.travelDate, confirmTarget.travelEndDate)}`
              : ''}
            {' · '}
            Total {formatCurrency(bookingAmount)}
          </p>

          <div className="card p-4 space-y-3 !shadow-none border border-border">
            <h3 className="text-[14px] font-semibold flex items-center gap-2">
              <CreditCard size={15} className="text-primary" /> Payment
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Pay to">
                <select
                  className="form-input"
                  value={payConfig.paymentMode}
                  disabled={confirmBusy}
                  onChange={(e) => {
                    const mode = e.target.value
                    const cp = Number(payConfig.companyPercent) || 50
                    let nextAmount = bookingAmount
                    if (mode === 'BOTH') {
                      nextAmount = Math.round(((bookingAmount * cp) / 100) * 100) / 100
                    } else if (payConfig.collectionType === 'HALF') {
                      nextAmount =
                        Math.round(
                          ((bookingAmount * (Number(payConfig.advancePercent) || 50)) / 100) *
                            100
                        ) / 100
                    }
                    setPayConfig((p) => ({ ...p, paymentMode: mode }))
                    setPayForm((f) => ({
                      ...f,
                      paidTo: mode === 'DRIVER' ? 'DRIVER' : 'COMPANY',
                      amount: String(nextAmount || ''),
                    }))
                  }}
                >
                  <option value="COMPANY">Company</option>
                  <option value="DRIVER">Driver</option>
                  <option value="BOTH">Both (split)</option>
                </select>
              </FormField>
              <FormField label="Method">
                <select
                  className="form-input"
                  value={payForm.paymentMethod}
                  disabled={confirmBusy}
                  onChange={(e) =>
                    setPayForm((p) => ({ ...p, paymentMethod: e.target.value }))
                  }
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </FormField>
              {(payConfig.paymentMode === 'COMPANY' || payConfig.paymentMode === 'DRIVER') && (
                <FormField label="Collection">
                  <select
                    className="form-input"
                    value={payConfig.collectionType}
                    disabled={confirmBusy}
                    onChange={(e) => {
                      const collectionType = e.target.value
                      setPayConfig((p) => ({ ...p, collectionType }))
                      const adv =
                        collectionType === 'HALF'
                          ? Math.round(
                              ((bookingAmount * (payConfig.advancePercent || 50)) / 100) * 100
                            ) / 100
                          : bookingAmount
                      setPayForm((f) => ({ ...f, amount: String(adv || '') }))
                    }}
                  >
                    <option value="FULL">Full payment</option>
                    <option value="HALF">Half / advance</option>
                  </select>
                </FormField>
              )}
              {payConfig.paymentMode === 'BOTH' ? (
                <>
                  <FormField label="Company % (pay now)">
                    <input
                      type="number"
                      className="form-input"
                      value={payConfig.companyPercent}
                      disabled={confirmBusy}
                      onChange={(e) => {
                        const cp = Math.min(100, Math.max(0, Number(e.target.value) || 0))
                        const companyNow =
                          Math.round(((bookingAmount * cp) / 100) * 100) / 100
                        setPayConfig((p) => ({
                          ...p,
                          companyPercent: cp,
                          driverPercent: 100 - cp,
                        }))
                        setPayForm((f) => ({
                          ...f,
                          paidTo: 'COMPANY',
                          amount: String(companyNow || ''),
                        }))
                      }}
                    />
                  </FormField>
                  <FormField label="Driver % (pay later)">
                    <input
                      type="number"
                      className="form-input"
                      value={payConfig.driverPercent}
                      readOnly
                    />
                  </FormField>
                </>
              ) : null}
              <FormField
                label={
                  payConfig.paymentMode === 'BOTH'
                    ? 'Company amount now (auto)'
                    : payConfig.collectionType === 'HALF'
                      ? 'Amount received now (editable for advance)'
                      : 'Amount received now (full payment)'
                }
                helper={
                  payConfig.paymentMode !== 'BOTH' && payConfig.collectionType === 'FULL'
                    ? 'Full payment — amount locked to total'
                    : undefined
                }
              >
                <input
                  className="form-input font-semibold"
                  type="number"
                  min={0}
                  value={payForm.amount}
                  disabled={confirmBusy}
                  readOnly={
                    payConfig.paymentMode !== 'BOTH' && payConfig.collectionType === 'FULL'
                  }
                  onChange={(e) => setPayForm((p) => ({ ...p, amount: e.target.value }))}
                />
              </FormField>
              {payForm.paymentMethod !== 'RAZORPAY' ? (
                <FormField label="Txn reference (optional)">
                  <input
                    className="form-input"
                    value={payForm.transactionReference}
                    disabled={confirmBusy}
                    onChange={(e) =>
                      setPayForm((p) => ({ ...p, transactionReference: e.target.value }))
                    }
                  />
                </FormField>
              ) : null}
            </div>

            {bookingAmount > 0 ? (
              <div className="rounded-lg border border-border bg-surface-muted px-3 py-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
                <span className="text-text-secondary">
                  Total{' '}
                  <span className="font-semibold text-text">{formatCurrency(bookingAmount)}</span>
                </span>
                <span className="text-text-secondary">
                  Paying now{' '}
                  <span className="font-semibold text-text">
                    {formatCurrency(Math.max(0, Number(payForm.amount) || 0))}
                  </span>
                </span>
                <span className="text-text-secondary">
                  Pending{' '}
                  <span className="font-semibold text-warning">
                    {formatCurrency(
                      Math.max(0, bookingAmount - (Number(payForm.amount) || 0))
                    )}
                  </span>
                </span>
              </div>
            ) : null}

            {payForm.paymentMethod === 'RAZORPAY' ? (
              <PaymentQrPanel
                leadCode={confirmTarget?.code}
                amount={Number(payForm.amount) || 0}
                paidTo={payConfig.paymentMode === 'DRIVER' ? 'DRIVER' : 'COMPANY'}
                disabled={confirmBusy || !razorpayReady}
                addToast={addToast}
                onStatus={(req) => setQrPayStatus(String(req?.status || '').toUpperCase())}
                prepare={async () => {
                  const code = confirmTarget.code
                  let qid =
                    confirmTarget.acceptedQuotation?.id ||
                    (await resolveQuotationId(confirmTarget))
                  if (!qid) throw new Error('Accept a quotation first')
                  if (!confirmTarget.acceptedQuotation?.id) {
                    await acceptQuotation(code, qid)
                  }
                  await saveFinalTrip(code, {
                    locationsSameAsLead: true,
                    travelDate: confirmTarget.travelDate
                      ? String(confirmTarget.travelDate).slice(0, 10)
                      : undefined,
                    travelEndDate: confirmTarget.travelEndDate
                      ? String(confirmTarget.travelEndDate).slice(0, 10)
                      : undefined,
                    pickupTime: confirmTarget.travelTime || '',
                    travelType: confirmTarget.tripType?.name || '',
                    vehicleType: confirmTarget.vehicleCategory?.name || '',
                    totalDays: calcTotalDays(
                      confirmTarget.travelDate,
                      confirmTarget.travelEndDate,
                      confirmTarget.totalDays || 1
                    ),
                    specialNotes: confirmTarget.remark || '',
                  })
                  await configurePayment(code, {
                    ...payConfig,
                    paymentTotalAmount: bookingAmount,
                  })
                  return code
                }}
              />
            ) : null}
          </div>
        </div>
      </Modal>
    </div>
  )
}
