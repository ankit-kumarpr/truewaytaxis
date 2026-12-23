import { formatCurrency } from '../../utils/format'
import { calcQuotationTotals } from '../../api/leads'
import OtherChargesEditor from './OtherChargesEditor'
import {
  hydrateOtherChargeItems,
  otherChargeItemsPayload,
  sumOtherChargeItems,
} from '../../utils/otherCharges'

export function sumExtras(toll, parking, other) {
  const n = (v) => {
    const x = Number(v)
    return Number.isFinite(x) ? x : 0
  }
  return Math.round((n(toll) + n(parking) + n(other)) * 100) / 100
}

/** Driver total fare = base + toll + parking + other */
export function driverSettlementTotal(base, toll = 0, parking = 0, other = 0) {
  const extras = sumExtras(toll, parking, other)
  const b = Number(base)
  const baseN = Number.isFinite(b) ? b : 0
  return Math.round((baseN + extras) * 100) / 100
}

export function driverSettlementTotalFromRow(row) {
  if (!row) return 0
  return driverSettlementTotal(
    row.booking?.driverFare ?? row.driverFare ?? row.driverBaseFare,
    row.tollCharges,
    row.parkingCharges,
    row.otherCharges
  )
}

/** Customer complete fare = trip price + GST − discount + extras */
export function completeFareParts({
  tripPrice,
  gstPercent,
  discount = 0,
  tollCharges = 0,
  parkingCharges = 0,
  otherCharges = 0,
} = {}) {
  return calcQuotationTotals({
    baseFare: Number(tripPrice) || 0,
    gstPercent: Number(gstPercent) || 0,
    discount: Number(discount) || 0,
    tollCharges,
    parkingCharges,
    otherCharges,
  })
}

export function completeFareFromRow(row, extras = {}) {
  if (!row) return null
  const quote = row.acceptedQuotation || {}
  const tripPrice = quote.baseFare ?? row.tripPrice
  if (tripPrice == null || tripPrice === '') {
    const fallback = row.booking?.totalAmount ?? row.totalAmount ?? row.quotationAmount
    return fallback == null || fallback === '' ? null : Number(fallback)
  }
  return completeFareParts({
    tripPrice,
    gstPercent: quote.gstPercent ?? row.gstPercent,
    discount: quote.discount ?? row.discount ?? 0,
    tollCharges: extras.tollCharges ?? row.tollCharges,
    parkingCharges: extras.parkingCharges ?? row.parkingCharges,
    otherCharges: extras.otherCharges ?? row.otherCharges,
  }).grandTotal
}

/** Pending = max(0, fare + extras − advance); empty fare and no extras → empty */
export function calcDriverPending(fare, advance, toll = 0, parking = 0, other = 0) {
  const extras = sumExtras(toll, parking, other)
  const hasFare = fare !== '' && fare != null && fare !== undefined
  const f = hasFare ? Number(fare) : NaN
  if (!hasFare && extras <= 0) return ''
  const fareN = Number.isFinite(f) ? f : 0
  const a = Number(advance)
  const adv = Number.isFinite(a) ? a : 0
  return String(Math.round(Math.max(0, fareN + extras - adv) * 100) / 100)
}

/** Build optional assign / PATCH body keys from form strings */
export function driverFareBodyFromForm(form = {}) {
  const body = {}
  if (form.driverFare !== undefined) {
    body.driverFare =
      form.driverFare === '' || form.driverFare == null ? null : Number(form.driverFare)
  }
  if (form.driverAdvancePaid !== undefined) {
    body.driverAdvancePaid =
      form.driverAdvancePaid === '' || form.driverAdvancePaid == null
        ? null
        : Number(form.driverAdvancePaid)
  }
  if (form.tollCharges !== undefined) {
    body.tollCharges =
      form.tollCharges === '' || form.tollCharges == null ? null : Number(form.tollCharges)
  }
  if (form.parkingCharges !== undefined) {
    body.parkingCharges =
      form.parkingCharges === '' || form.parkingCharges == null
        ? null
        : Number(form.parkingCharges)
  }
  if (form.otherChargeItems !== undefined) {
    const items = otherChargeItemsPayload(form.otherChargeItems)
    body.otherChargeItems = items
    body.otherCharges = items.length ? sumOtherChargeItems(items) : null
  } else if (form.otherCharges !== undefined) {
    body.otherCharges =
      form.otherCharges === '' || form.otherCharges == null ? null : Number(form.otherCharges)
  }
  return body
}

export function moneyToInput(v) {
  if (v == null || v === '') return ''
  const n = Number(v)
  return Number.isFinite(n) ? String(n) : ''
}

export function resolveBookingTotalFare(rowOrBooking) {
  if (!rowOrBooking) return null
  const booking = rowOrBooking.booking || rowOrBooking
  const n = Number(
    booking?.totalAmount ?? rowOrBooking.totalAmount ?? rowOrBooking.quotationAmount ?? NaN
  )
  return Number.isFinite(n) ? n : null
}

export function isDriverFareOverTotal(driverFare, totalFare) {
  if (totalFare == null || !Number.isFinite(Number(totalFare))) return false
  if (driverFare === '' || driverFare == null) return false
  const d = Number(driverFare)
  if (!Number.isFinite(d)) return false
  return d > Number(totalFare)
}

/** How much margin goes negative when driver fare > total (0 if not over). */
export function driverFareDeficit(driverFare, totalFare) {
  if (!isDriverFareOverTotal(driverFare, totalFare)) return 0
  return Math.round((Number(driverFare) - Number(totalFare)) * 100) / 100
}

export function driverFareOverConfirmMessage(driverFare, totalFare) {
  const loss = driverFareDeficit(driverFare, totalFare)
  const d = Number(driverFare)
  const t = Number(totalFare)
  return `Driver fare (${formatCurrency(d)}) is higher than total fare (${formatCurrency(t)}). Margin will go negative by ${formatCurrency(loss)} (−${formatCurrency(loss)}). Continue assign?`
}

function MiniMoney({ label, value, disabled, onChange, readOnly = false }) {
  return (
    <label className="min-w-0 flex flex-col gap-0.5">
      <span className="text-[10px] font-medium uppercase tracking-wide text-text-secondary">
        {label}
      </span>
      <input
        type={readOnly ? 'text' : 'number'}
        min={readOnly ? undefined : '0'}
        step={readOnly ? undefined : '0.01'}
        className={`w-full rounded-md border border-border bg-white px-2 py-1.5 text-[12px] tabular-nums outline-none focus:border-primary ${
          readOnly || disabled ? 'bg-surface-muted text-text' : ''
        }`}
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        tabIndex={readOnly ? -1 : undefined}
        placeholder="0"
        onChange={(e) => onChange?.(e.target.value)}
      />
    </label>
  )
}

/**
 * Driver settlement: base + extras → Driver fare (total), advance, pending.
 */
export default function DriverFareFields({
  driverFare = '',
  driverAdvancePaid = '',
  tollCharges = '',
  parkingCharges = '',
  otherCharges = '',
  otherChargeItems = null,
  totalFare = null,
  tripPrice = null,
  gstPercent = null,
  discount = 0,
  onChange,
  compact = false,
  disabled = false,
  fareDisabled = false,
  showExtras = true,
  showFare = true,
}) {
  const fareLocked = disabled || fareDisabled
  const editorItems = Array.isArray(otherChargeItems)
    ? otherChargeItems
    : hydrateOtherChargeItems(null, otherCharges)
  const otherTotal = Array.isArray(otherChargeItems)
    ? sumOtherChargeItems(otherChargeItems)
    : otherCharges
  const extras = sumExtras(tollCharges, parkingCharges, otherTotal)
  const pending = calcDriverPending(
    driverFare,
    driverAdvancePaid,
    tollCharges,
    parkingCharges,
    otherTotal
  )
  const completeParts =
    tripPrice != null && tripPrice !== ''
      ? completeFareParts({
          tripPrice,
          gstPercent,
          discount,
          tollCharges,
          parkingCharges,
          otherCharges: otherTotal,
        })
      : null
  const completeN = completeParts
    ? completeParts.grandTotal
    : totalFare == null || totalFare === ''
      ? null
      : Number(totalFare)
  const hasTripTotal = completeN != null && Number.isFinite(completeN)
  const overTotal = isDriverFareOverTotal(driverFare, completeN)
  const fareN = Number(driverFare)
  const baseN = Number.isFinite(fareN) ? fareN : 0
  const driverTotal = driverSettlementTotal(
    driverFare,
    tollCharges,
    parkingCharges,
    otherTotal
  )
  const showDriverTotal =
    extras > 0 || (driverFare !== '' && driverFare != null && Number.isFinite(fareN))

  return (
    <div className={`space-y-2.5 ${compact ? '' : ''}`}>
      {hasTripTotal ? (
        <div className="rounded-md border border-border bg-surface-muted px-3 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
              Complete fare
            </p>
            <p className="text-[11px] text-text-secondary tabular-nums mt-0.5">
              {completeParts
                ? `Trip ${formatCurrency(completeParts.baseFare)} + GST ${formatCurrency(completeParts.gstAmount)} + extras ${formatCurrency(completeParts.additionalCharges)}`
                : 'Trip fare and extras combined'}
            </p>
          </div>
          <p className="text-[18px] font-semibold tabular-nums text-text shrink-0">
            {formatCurrency(completeN)}
          </p>
        </div>
      ) : null}

      {showFare ? (
        <div className="grid grid-cols-3 gap-2">
          <MiniMoney
            label="Base"
            value={driverFare}
            disabled={fareLocked}
            onChange={(v) => onChange?.({ driverFare: v })}
          />
          <MiniMoney
            label="Advance"
            value={driverAdvancePaid}
            disabled={fareLocked}
            onChange={(v) => onChange?.({ driverAdvancePaid: v })}
          />
          <MiniMoney label="Pending" value={pending} readOnly disabled />
        </div>
      ) : null}

      {showExtras ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <MiniMoney
              label="Toll"
              value={tollCharges}
              disabled={disabled}
              onChange={(v) => onChange?.({ tollCharges: v })}
            />
            <MiniMoney
              label="Parking"
              value={parkingCharges}
              disabled={disabled}
              onChange={(v) => onChange?.({ parkingCharges: v })}
            />
          </div>
          <OtherChargesEditor
            compact
            items={editorItems}
            disabled={disabled}
            onChange={(rows) => {
              const total = sumOtherChargeItems(rows)
              onChange?.({
                otherChargeItems: rows,
                otherCharges: total > 0 ? String(total) : '',
              })
            }}
          />
        </div>
      ) : null}

      {showFare && showDriverTotal ? (
        <div className="rounded-md border border-primary/25 bg-primary/5 px-3 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">
              Total fare
            </p>
            <p className="text-[11px] text-text-secondary tabular-nums mt-0.5">
              Base {formatCurrency(baseN)}
              {extras > 0 ? ` + extras ${formatCurrency(extras)}` : ''}
              {pending !== '' ? ` · Pending ${formatCurrency(pending)}` : ''}
            </p>
          </div>
          <p className="text-[18px] font-semibold tabular-nums text-text shrink-0">
            {formatCurrency(driverTotal)}
          </p>
        </div>
      ) : null}

      {showFare && overTotal ? (
        <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-md px-2.5 py-1.5">
          Base ({formatCurrency(Number(driverFare))}) is higher than complete fare (
          {formatCurrency(completeN)}). Margin goes{' '}
          <strong>−{formatCurrency(driverFareDeficit(driverFare, completeN))}</strong>.
        </p>
      ) : null}
    </div>
  )
}
