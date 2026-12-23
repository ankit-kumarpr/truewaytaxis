import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Modal from './Modal'
import StatusBadge from './StatusBadge'
import CustomerTypeBadge, { customerTypeLabel } from './CustomerTypeBadge'
import DriverFareFields, {
  completeFareFromRow,
  driverFareBodyFromForm,
  moneyToInput,
} from './DriverFareFields'
import { getPaymentSummary, updateFleetDriverFare } from '../../api/leads'
import { useToast } from '../../context/ToastContext'
import { formatCurrency, formatDate, formatTravelRange } from '../../utils/format'
import {
  hydrateOtherChargeItems,
  otherChargeItemsPayload,
  sumOtherChargeItems,
} from '../../utils/otherCharges'

function DetailItem({ label, children }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
        {label}
      </p>
      <div className="mt-0.5 text-[12px] font-medium text-text break-words">{children}</div>
    </div>
  )
}

/**
 * Details for Unassigned / Assigned / Completed list rows.
 * Driver settlement (fare + toll/parking/other) editable even after complete.
 */
export default function BookingRowDetailsModal({
  open,
  row,
  onClose,
  onAssign,
  onComplete,
  onSaved,
  canAssign = false,
  canComplete = false,
}) {
  const { addToast } = useToast()
  const [paySummary, setPaySummary] = useState(null)
  const [payLoading, setPayLoading] = useState(false)
  const [settleBusy, setSettleBusy] = useState(false)
  const [settle, setSettle] = useState({
    driverFare: '',
    driverAdvancePaid: '',
    tollCharges: '',
    parkingCharges: '',
    otherCharges: '',
    otherChargeItems: [],
  })
  const [liveBooking, setLiveBooking] = useState(null)

  useEffect(() => {
    if (!open || !row?.code) {
      setPaySummary(null)
      return
    }
    let cancelled = false
    setPayLoading(true)
    getPaymentSummary(row.code)
      .then((json) => {
        if (!cancelled) setPaySummary(json.data || null)
      })
      .catch(() => {
        if (!cancelled) setPaySummary(null)
      })
      .finally(() => {
        if (!cancelled) setPayLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, row?.code])

  useEffect(() => {
    if (!open || !row) return
    const b = row.booking || {}
    setLiveBooking(b)
    setSettle({
      driverFare: moneyToInput(b.driverFare),
      driverAdvancePaid: moneyToInput(b.driverAdvancePaid),
      tollCharges: moneyToInput(row.tollCharges ?? row.acceptedQuotation?.tollCharges),
      parkingCharges: moneyToInput(
        row.parkingCharges ?? row.acceptedQuotation?.parkingCharges
      ),
      otherCharges: moneyToInput(row.otherCharges ?? row.acceptedQuotation?.otherCharges),
      otherChargeItems: hydrateOtherChargeItems(
        row.otherChargeItems ?? row.acceptedQuotation?.otherChargeItems,
        row.otherCharges ?? row.acceptedQuotation?.otherCharges
      ),
    })
  }, [open, row])

  if (!row) return null

  const becameCustomer = Boolean(row.convertedCustomer?.code || row.becameCustomer)
  const customerTypeValue = String(row.convertedCustomer?.customerType || '').toUpperCase()
  const typeLabel = customerTypeValue ? customerTypeLabel(customerTypeValue) : 'Normal'
  const booking = liveBooking || row.booking || {}
  const extrasNow = {
    tollCharges: settle.tollCharges,
    parkingCharges: settle.parkingCharges,
    otherCharges: Array.isArray(settle.otherChargeItems)
      ? sumOtherChargeItems(settle.otherChargeItems)
      : settle.otherCharges,
  }
  const liveComplete = completeFareFromRow(
    { ...row, booking },
    extrasNow
  )
  const totalFare =
    liveComplete ??
    paySummary?.totalAmount ??
    booking.totalAmount ??
    row.quotationAmount
  const paid =
    paySummary?.totalReceived != null
      ? Number(paySummary.totalReceived)
      : Number(booking.totalReceived) || 0
  const pending = Math.max(0, (Number(totalFare) || 0) - paid)
  const paymentStatus =
    paySummary?.paymentStatus || row.paymentStatus || booking.paymentStatus || null
  const paymentMode =
    paySummary?.paymentMode || row.paymentMode || booking.paymentMode || null
  const records = Array.isArray(paySummary?.records) ? paySummary.records : []

  const showAssign =
    canAssign &&
    typeof onAssign === 'function' &&
    ['UNASSIGNED', 'ASSIGNED', 'TRIP_STARTED'].includes(row.status)
  const isUnassigned = row.status === 'UNASSIGNED'
  const showComplete =
    canComplete &&
    typeof onComplete === 'function' &&
    ['ASSIGNED', 'TRIP_STARTED'].includes(row.status)
  const requestedVehicleType =
    row.vehicleCategory?.name ||
    booking.vehicleType ||
    row.finalTrip?.vehicleType ||
    ''
  const assignedVehicleType = booking.vehicle?.category?.name || ''

  const canEditSettlement = Boolean(row.code && row.booking)

  const saveSettlement = async () => {
    if (!canEditSettlement) return
    setSettleBusy(true)
    try {
      const body = isUnassigned
        ? {
            tollCharges:
              settle.tollCharges === '' ? null : Number(settle.tollCharges),
            parkingCharges:
              settle.parkingCharges === '' ? null : Number(settle.parkingCharges),
            otherCharges: (() => {
              const items = otherChargeItemsPayload(settle.otherChargeItems)
              return items.length ? sumOtherChargeItems(items) : null
            })(),
            otherChargeItems: otherChargeItemsPayload(settle.otherChargeItems),
          }
        : driverFareBodyFromForm(settle)
      const json = await updateFleetDriverFare(row.code, body)
      const b = json.data?.booking || {}
      setLiveBooking((prev) => ({
        ...(prev || {}),
        ...b,
        driverFare: b.driverFare ?? null,
        driverAdvancePaid: b.driverAdvancePaid ?? null,
        driverPending: b.driverPending ?? null,
        totalAmount: b.totalAmount ?? prev?.totalAmount ?? null,
        paymentStatus: b.paymentStatus ?? prev?.paymentStatus ?? null,
      }))
      setSettle((f) => ({
        ...f,
        driverFare: moneyToInput(b.driverFare ?? f.driverFare),
        driverAdvancePaid: moneyToInput(b.driverAdvancePaid ?? f.driverAdvancePaid),
        tollCharges: moneyToInput(json.data?.tollCharges ?? f.tollCharges),
        parkingCharges: moneyToInput(json.data?.parkingCharges ?? f.parkingCharges),
        otherCharges: moneyToInput(json.data?.otherCharges ?? f.otherCharges),
        otherChargeItems: hydrateOtherChargeItems(
          json.data?.otherChargeItems ?? f.otherChargeItems,
          json.data?.otherCharges ?? f.otherCharges
        ),
      }))
      addToast(isUnassigned ? 'Extra charges saved' : 'Settlement saved', 'success')
      try {
        const payJson = await getPaymentSummary(row.code)
        setPaySummary(payJson.data || null)
      } catch {
        /* keep previous summary */
      }
      if (typeof onSaved === 'function') onSaved()
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSettleBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={row.uniqueId || row.name || 'Booking details'}
      size="md"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          {showAssign ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onClose()
                onAssign(row)
              }}
            >
              {row.status === 'UNASSIGNED' ? 'Assign fleet' : 'Change fleet'}
            </button>
          ) : null}
          {showComplete ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onComplete(row)}
            >
              Complete
            </button>
          ) : null}
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={row.status} />
          {paymentStatus ? <StatusBadge status={paymentStatus} /> : null}
          {booking.uniqueId ? (
            <span className="text-[11px] text-text-secondary">{booking.uniqueId}</span>
          ) : null}
        </div>

        <div className="grid grid-cols-3 gap-x-3 gap-y-2.5 rounded-md border border-border bg-surface-muted px-3 py-2.5">
          <DetailItem label="Customer">
            <span className="block truncate" title={row.name}>
              {row.name || '—'}
            </span>
            <span className="block text-[11px] font-normal text-text-secondary">
              {row.phone || '—'}
              {row.email ? ` · ${row.email}` : ''}
            </span>
          </DetailItem>
          <DetailItem label="Type">
            <CustomerTypeBadge
              type={customerTypeValue || 'UNVERIFIED'}
              label={typeLabel}
              size="xs"
              to={
                becameCustomer && row.convertedCustomer?.code
                  ? `/customers/${row.convertedCustomer.code}`
                  : undefined
              }
            />
          </DetailItem>
          <DetailItem label="Travel">
            {formatTravelRange(row.travelDate, row.travelEndDate)}
            {row.travelTime ? (
              <span className="block text-[11px] font-normal text-text-secondary">
                {row.travelTime}
              </span>
            ) : null}
          </DetailItem>
          <DetailItem label="Total fare">
            {totalFare != null ? formatCurrency(totalFare) : '—'}
          </DetailItem>
          <DetailItem label="Pickup">{row.pickupLocation || '—'}</DetailItem>
          <DetailItem label="Drop">{row.dropLocation || '—'}</DetailItem>
          <DetailItem label="Requested vehicle">
            {requestedVehicleType || '—'}
          </DetailItem>
          <DetailItem label="Trip type">
            {row.tripType?.name || booking.travelType || row.finalTrip?.travelType || '—'}
          </DetailItem>
          {String(row.remark || '').trim() ? (
            <div className="col-span-3 min-w-0">
              <DetailItem label="Remark">
                <span className="whitespace-pre-wrap font-normal">{row.remark}</span>
              </DetailItem>
            </div>
          ) : null}
        </div>

        <div className="rounded-md border border-border px-3 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary mb-2">
            Customer payment
          </p>
          {payLoading ? (
            <p className="text-[12px] text-text-secondary">Loading payments…</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <DetailItem label="Total">
                  {totalFare != null ? formatCurrency(totalFare) : '—'}
                </DetailItem>
                <DetailItem label="Paid">{formatCurrency(paid)}</DetailItem>
                <DetailItem label="Pending">{formatCurrency(pending)}</DetailItem>
                <DetailItem label="Mode">{paymentMode || '—'}</DetailItem>
              </div>
              {records.length > 0 ? (
                <ul className="mt-2 space-y-1 border-t border-border pt-2">
                  {records.map((p, idx) => (
                    <li
                      key={p.id || p._id || idx}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]"
                    >
                      <span className="font-semibold tabular-nums">
                        {formatCurrency(p.amount)}
                      </span>
                      <span className="text-text-secondary">
                        {p.paymentMethod || '—'}
                        {p.paidTo ? ` · ${p.paidTo}` : ''}
                      </span>
                      {p.paymentDate || p.createdAt ? (
                        <span className="text-text-secondary">
                          · {formatDate(p.paymentDate || p.createdAt)}
                        </span>
                      ) : null}
                      {p.transactionReference ? (
                        <span
                          className="text-text-secondary break-all"
                          title={p.transactionReference}
                        >
                          · Txn ID: {p.transactionReference}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[11px] text-text-secondary">
                  {paid > 0
                    ? 'No payment line items listed.'
                    : 'No customer payment recorded yet.'}
                </p>
              )}
            </>
          )}
        </div>

        {!isUnassigned ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2.5 rounded-md border border-border px-3 py-2.5">
            <DetailItem label="Vendor">
              {booking.vendor?.name ||
                (booking.assignmentStatus === 'ASSIGNED' || booking.driver
                  ? 'Other'
                  : '—')}
              {booking.vendor?.phone ? (
                <span className="block text-[11px] font-normal text-text-secondary">
                  {booking.vendor.phone}
                </span>
              ) : null}
            </DetailItem>
            <DetailItem label="Driver">
              {booking.driver?.name || '—'}
              {booking.driver?.phone ? (
                <span className="block text-[11px] font-normal text-text-secondary">
                  {booking.driver.phone}
                </span>
              ) : null}
            </DetailItem>
            <DetailItem label="Vehicle">
              {booking.vehicle?.vehicleNumber || '—'}
              {assignedVehicleType ? (
                <span className="text-text-secondary font-normal">
                  {' '}
                  · {assignedVehicleType}
                </span>
              ) : null}
            </DetailItem>
          </div>
        ) : null}

        {canEditSettlement ? (
          <div className="rounded-md border border-dashed border-border px-3 py-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
                {isUnassigned ? 'Extra charges' : 'Driver settlement'}
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={settleBusy}
                onClick={saveSettlement}
              >
                {settleBusy ? 'Saving…' : 'Save'}
              </button>
            </div>
            <DriverFareFields
              compact
              tripPrice={row.acceptedQuotation?.baseFare ?? row.tripPrice}
              gstPercent={row.acceptedQuotation?.gstPercent ?? row.gstPercent}
              discount={row.acceptedQuotation?.discount ?? 0}
              totalFare={totalFare}
              driverFare={settle.driverFare}
              driverAdvancePaid={settle.driverAdvancePaid}
              tollCharges={settle.tollCharges}
              parkingCharges={settle.parkingCharges}
              otherCharges={settle.otherCharges}
              otherChargeItems={settle.otherChargeItems}
              disabled={settleBusy}
              showFare={!isUnassigned}
              showExtras
              onChange={(patch) => setSettle((f) => ({ ...f, ...patch }))}
            />
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 text-[12px]">
          <Link to={`/leads/${row.code}?tab=booking`} className="text-primary hover:underline">
            Open booking
          </Link>
          <span className="text-border">·</span>
          <Link to={`/leads/${row.code}`} className="text-primary hover:underline">
            View lead
          </Link>
        </div>
      </div>
    </Modal>
  )
}
