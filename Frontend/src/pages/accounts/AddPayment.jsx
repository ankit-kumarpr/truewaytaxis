import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, RefreshCw, Save, Search, X } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormField from '../../components/ui/FormField'
import EmptyState from '../../components/ui/EmptyState'
import SearchInput from '../../components/ui/SearchInput'
import Modal from '../../components/ui/Modal'
import CustomerTypeBadge from '../../components/ui/CustomerTypeBadge'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  searchPayableTrips,
  buildDriverPayoutFormData,
  recordDriverPayout,
  updateDriverPayoutEntry,
} from '../../api/accounts'
import {
  buildPaymentRecordFormData,
  getPaymentSummary,
  recordPayment,
  updatePayment,
} from '../../api/leads'
import { PAYMENT_METHOD_OPTIONS } from '../../api/payments'
import { formatCurrency, formatDateTime, formatTravelRange } from '../../utils/format'

const TYPE_OPTIONS = [
  { value: 'FULL', label: 'Full' },
  { value: 'HALF', label: 'Half / Advance' },
  { value: 'PARTIAL', label: 'Partial' },
]

const EDIT_WINDOW_MS = 60 * 60 * 1000

function formatEditCountdown(createdAt, nowMs) {
  const created = createdAt ? new Date(createdAt).getTime() : 0
  if (!created) return null
  const left = EDIT_WINDOW_MS - (nowMs - created)
  if (left <= 0) return null
  const totalSec = Math.floor(left / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  const pad = (n) => String(n).padStart(2, '0')
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`
  return `${pad(m)}:${pad(s)}`
}

const toDateTimeLocal = (value = new Date()) => {
  const d = value instanceof Date ? value : new Date(value)
  const src = Number.isNaN(d.getTime()) ? new Date() : d
  const pad = (n) => String(n).padStart(2, '0')
  return `${src.getFullYear()}-${pad(src.getMonth() + 1)}-${pad(src.getDate())}T${pad(src.getHours())}:${pad(src.getMinutes())}`
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

const payoutPendingOf = (row) => {
  const p = row?.booking?.driverPayout
  if (p?.pending != null) return Math.max(0, Number(p.pending) || 0)
  return 0
}

const mapPayoutEntries = (row) => {
  const history = Array.isArray(row?.booking?.driverPayout?.history)
    ? row.booking.driverPayout.history
    : []
  const driverName = row?.booking?.driver?.name || ''
  return history.map((h) => ({
    id: h.id,
    kind: 'PAYOUT',
    amount: h.amount,
    paidTo: 'DRIVER',
    paymentMethod: h.method || '',
    paymentType: h.payoutType || '',
    transactionReference: h.reference || '',
    notes: h.notes || '',
    paymentDate: h.paymentDate || '',
    createdAt: h.createdAt || null,
    recordedBy: h.recordedBy || null,
    editWindowOpen: Boolean(h.editWindowOpen),
    isVoid: false,
    driverName,
    vendorName: driverName,
    proof: h.proofUrl ? { url: h.proofUrl, originalName: h.proofName || '' } : null,
  }))
}

const mergePayEntries = (records, row) => {
  const customerRows = (Array.isArray(records) ? records : []).map((r) => ({
    ...r,
    kind: r.kind || 'PAYMENT',
  }))
  return [...customerRows, ...mapPayoutEntries(row)].sort((a, b) => {
    const ta = new Date(a.createdAt || a.paymentDate || 0).getTime()
    const tb = new Date(b.createdAt || b.paymentDate || 0).getTime()
    return tb - ta
  })
}

const emptyForm = () => ({
  amount: '',
  paymentType: 'FULL',
  paymentMethod: 'UPI',
  paidFrom: 'CUSTOMER',
  transactionStatus: 'PAID',
  driverId: '',
  transactionReference: '',
  notes: '',
  paymentDate: toDateTimeLocal(),
  proofFile: null,
})

export default function AddPayment() {
  const { addToast } = useToast()
  const { user, isSuperAdmin } = useAuth()

  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState([])
  const [selected, setSelected] = useState(null)
  const [payEntries, setPayEntries] = useState([])
  const [payPending, setPayPending] = useState(null)
  const [payLoading, setPayLoading] = useState(false)

  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const proofInputRef = useRef(null)

  const [editTarget, setEditTarget] = useState(null)
  const [editForm, setEditForm] = useState(null)
  const [editBusy, setEditBusy] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!payEntries.length) return undefined
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [payEntries.length])

  const runSearch = async (e) => {
    e?.preventDefault?.()
    const raw = query.trim()
    if (!raw) {
      addToast('Enter name, phone, lead ID, or travel date', 'warning')
      return
    }
    setSearching(true)
    setSelected(null)
    setPayEntries([])
    setPayPending(null)
    try {
      const dateMatch = raw.match(/^(\d{4}-\d{2}-\d{2})$/)
      const params = { limit: 30 }
      if (dateMatch) params.travelDate = dateMatch[1]
      else params.search = raw
      const json = await searchPayableTrips(params)
      const rows = Array.isArray(json.data) ? json.data : []
      setResults(rows)
      if (!rows.length) addToast('No trips found', 'warning')
      else if (rows.length === 1) pickTrip(rows[0])
    } catch (err) {
      addToast(err.message || 'Search failed', 'error')
      setResults([])
    } finally {
      setSearching(false)
    }
  }

  const clearProof = () => {
    setForm((f) => ({ ...f, proofFile: null }))
    if (proofInputRef.current) proofInputRef.current.value = ''
  }

  const applyPaySummaryToSelected = (base, data) => {
    if (!base) return
    const total = Number(data?.totalAmount ?? base.booking?.totalAmount) || 0
    const received = Number(data?.totalReceived) || 0
    setSelected({
      ...base,
      booking: {
        ...(base.booking || {}),
        totalAmount: total,
        totalReceived: received,
        balance: Math.max(0, Math.round((total - received) * 100) / 100),
        paymentStatus: data?.paymentStatus || base.booking?.paymentStatus,
      },
    })
  }

  const entryEditable = (p) => {
    if (isSuperAdmin || String(user?.role || '').toUpperCase() === 'ADMIN') return true
    const created = p?.createdAt ? new Date(p.createdAt).getTime() : 0
    if (!created || nowMs - created > EDIT_WINDOW_MS) return false
    const byId = String(p?.recordedBy?.id || '')
    const me = String(user?.id || user?._id || '')
    return Boolean(byId && me && byId === me)
  }

  const loadPayEntries = async (leadCode, row) => {
    if (!leadCode || !row) {
      setPayEntries([])
      setPayPending(null)
      return null
    }
    setPayLoading(true)
    try {
      const json = await getPaymentSummary(leadCode)
      const data = json.data || null
      setPayEntries(mergePayEntries(data?.records, row))
      setPayPending(
        data?.totalPending != null ? Number(data.totalPending) : null
      )
      applyPaySummaryToSelected(row, data)
      return data
    } catch {
      setPayEntries(mapPayoutEntries(row))
      setPayPending(null)
      return null
    } finally {
      setPayLoading(false)
    }
  }

  const refreshSelectedTrip = async (row) => {
    const q = String(row?.leadUniqueId || row?.leadCode || '').trim()
    if (!q) return row
    try {
      const json = await searchPayableTrips({ search: q, limit: 10 })
      const rows = Array.isArray(json.data) ? json.data : []
      const match =
        rows.find((r) => r.leadCode === row.leadCode) || rows[0] || row
      setSelected(match)
      setResults((prev) =>
        prev.length
          ? prev.map((r) => (r.leadCode === match.leadCode ? match : r))
          : prev
      )
      return match
    } catch {
      return row
    }
  }

  const openEditEntry = (p) => {
    if (!entryEditable(p)) {
      addToast(
        p?.editWindowOpen
          ? 'Only the person who created this entry can edit it within 1 hour'
          : 'After 1 hour, only an admin can edit this entry',
        'warning'
      )
      return
    }
    setEditTarget(p)
    setEditForm({
      amount: p.amount != null ? String(p.amount) : '',
      paidTo: p.paidTo === 'DRIVER' ? 'DRIVER' : 'COMPANY',
      paymentMethod: p.paymentMethod || 'UPI',
      paymentType: p.paymentType || 'PARTIAL',
      transactionReference: p.transactionReference || '',
      notes: p.notes || '',
      paymentDate: toDateTimeLocal(
        p.kind === 'PAYOUT' ? p.createdAt || p.paymentDate || new Date() : p.paymentDate || p.createdAt || new Date()
      ),
    })
  }

  const saveEditEntry = async () => {
    if (!selected?.leadCode || !editTarget?.id || !editForm) return
    const amount = Number(editForm.amount)
    if (!(amount > 0)) {
      addToast('Valid amount required', 'warning')
      return
    }
    const isPayout = editTarget.kind === 'PAYOUT'
    if (isPayout) {
      const owed = Number(selected.booking?.driverPayout?.owed) || 0
      const paid = Number(selected.booking?.driverPayout?.paid) || 0
      const oldAmt = Number(editTarget.amount) || 0
      const remaining = Math.max(0, round2(owed - (paid - oldAmt)))
      if (owed > 0 && amount > remaining + 0.05) {
        addToast(
          `Amount cannot exceed driver payout. Max for this entry is ${remaining}`,
          'warning'
        )
        return
      }
    } else {
      const fare = Number(selected.booking?.totalAmount) || 0
      const paid = Number(selected.booking?.totalReceived) || 0
      const oldAmt = Number(editTarget.amount) || 0
      const remaining = Math.max(
        0,
        Math.round((fare - (paid - oldAmt)) * 100) / 100
      )
      if (fare > 0 && amount > remaining + 0.01) {
        addToast(
          `Amount cannot exceed fare. Max for this entry is ${remaining}`,
          'warning'
        )
        return
      }
    }
    setEditBusy(true)
    try {
      if (isPayout) {
        if (!selected.booking?.id) {
          addToast('Booking not found', 'warning')
          return
        }
        await updateDriverPayoutEntry(selected.booking.id, editTarget.id, {
          amount,
          method: editForm.paymentMethod,
          payoutType: editForm.paymentType,
          reference: editForm.transactionReference,
          notes: editForm.notes,
          paymentDate: editForm.paymentDate,
        })
        addToast('Driver payout entry updated', 'success')
      } else {
        await updatePayment(selected.leadCode, editTarget.id, {
          amount,
          paidTo: editForm.paidTo,
          paymentMethod: editForm.paymentMethod,
          paymentType: editForm.paymentType,
          transactionReference: editForm.transactionReference,
          notes: editForm.notes,
          paymentDate: editForm.paymentDate,
        })
        addToast('Payment entry updated', 'success')
      }
      setEditTarget(null)
      setEditForm(null)
      const refreshed = await refreshSelectedTrip(selected)
      await loadPayEntries(refreshed.leadCode, refreshed)
    } catch (err) {
      addToast(err.message || 'Update failed', 'error')
    } finally {
      setEditBusy(false)
    }
  }

  const pickTrip = (row) => {
    setSelected(row)
    setPayEntries([])
    setPayPending(null)
    setForm((f) => ({
      ...emptyForm(),
      paymentDate: toDateTimeLocal(),
      amount:
        row.booking?.balance > 0 ? String(row.booking.balance) : String(row.booking?.totalAmount || ''),
      driverId: row.booking?.driver?.id || '',
    }))
    loadPayEntries(row.leadCode, row)
  }

  const summary = useMemo(() => {
    if (!selected?.booking) return null
    const b = selected.booking
    return {
      bookingNo: b.uniqueId || '—',
      customer: `${selected.name || '—'} (${selected.phone || '—'})`,
      journey: `${selected.pickup || '—'} — ${selected.drop || '—'}`,
      journeyDate: formatTravelRange(selected.travelDate, selected.travelEndDate),
      finalFare: b.totalAmount,
      totalPaid: b.totalReceived,
      balance: b.balance,
      paymentStatus: b.paymentStatus,
      driverFare:
        b.driverPayout?.driverTotal ??
        ((Number(b.driverFare) || Number(b.driverShare) || 0) +
          (Number(b.driverPayout?.extras) || 0)),
      driverName: b.driver?.name || '—',
      commission: b.companyShare,
      gst: b.gstAmount,
      withoutGst: b.fareWithoutGst,
      withGst: b.fareWithGst,
      payoutOwed: b.driverPayout?.owed,
      payoutPaid: b.driverPayout?.paid,
      payoutPending: payoutPendingOf(selected),
      payoutStatus: b.driverPayout?.status || 'UNPAID',
    }
  }, [selected])

  const handleSave = async (e) => {
    e.preventDefault()
    if (!selected?.leadCode) {
      addToast('Select a trip first', 'warning')
      return
    }
    const amount = Number(form.amount)
    if (!(amount > 0)) {
      addToast('Valid amount required', 'warning')
      return
    }
    if (String(form.transactionStatus || 'PAID').toUpperCase() === 'UNPAID') {
      addToast('Unpaid entries cannot be saved. Set transaction status to Paid', 'warning')
      return
    }
    if (form.paidFrom === 'DRIVER') {
      if (!selected.booking?.id) {
        addToast('This lead has no booking', 'warning')
        return
      }
      if (!selected.booking?.driver?.id) {
        addToast('Assign a driver to this trip first', 'warning')
        return
      }
      const owed = Number(selected.booking?.driverPayout?.owed) || 0
      const pending = payoutPendingOf(selected)
      const status = String(selected.booking?.driverPayout?.status || '').toUpperCase()
      if (!(owed > 0)) {
        addToast('Set the driver fare before recording a payout', 'warning')
        return
      }
      if (status === 'PAID' || pending <= 0) {
        addToast('Driver payout is already fully paid', 'warning')
        return
      }
      if (amount > pending + 0.05) {
        addToast(
          `Amount cannot exceed driver payout pending. Max ${pending}`,
          'warning'
        )
        return
      }
    } else {
      const fare = Number(selected.booking?.totalAmount) || 0
      const paid = Number(selected.booking?.totalReceived) || 0
      const remaining = Math.max(0, Math.round((fare - paid) * 100) / 100)
      if (fare > 0 && amount > remaining + 0.01) {
        addToast(
          `Amount cannot exceed fare. Pending max ${remaining}`,
          'warning'
        )
        return
      }
    }

    setSaving(true)
    try {
      if (form.paidFrom === 'DRIVER') {
        await recordDriverPayout(
          buildDriverPayoutFormData({
            leadCode: selected.leadCode,
            amount,
            method: form.paymentMethod,
            payoutType: form.paymentType,
            reference: form.transactionReference,
            notes: form.notes,
            paymentDate: form.paymentDate,
            proofFile: form.proofFile || undefined,
          })
        )
        addToast('Driver payout saved', 'success')
        const refreshed = await refreshSelectedTrip(selected)
        await loadPayEntries(refreshed.leadCode, refreshed)
        const pending = payoutPendingOf(refreshed)
        setForm({
          ...emptyForm(),
          paidFrom: 'DRIVER',
          amount: pending > 0 ? String(pending) : '',
          driverId: refreshed.booking?.driver?.id || '',
        })
      } else {
        await recordPayment(
          selected.leadCode,
          buildPaymentRecordFormData({
            amount,
            paidTo: 'COMPANY',
            paymentMethod: form.paymentMethod,
            transactionReference: form.transactionReference,
            paymentDate: form.paymentDate,
            notes: form.notes,
            paymentType: form.paymentType,
            allowAnySide: true,
            proof: form.proofFile ? { file: form.proofFile } : undefined,
          })
        )
        addToast('Payment saved', 'success')
        const refreshed = await refreshSelectedTrip(selected)
        const data = await loadPayEntries(refreshed.leadCode, refreshed)
        const bal =
          data?.totalPending != null
            ? Number(data.totalPending)
            : Number(refreshed.booking?.balance) || 0
        setForm({
          ...emptyForm(),
          amount: bal > 0 ? String(bal) : '',
          driverId: refreshed.booking?.driver?.id || '',
        })
      }
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Add payment"
        subtitle="Search by lead, phone, ID, or travel date. Customer is collection. Vendor (Driver) is driver payout."
        actions={
          <div className="flex gap-2 flex-wrap">
            <Link to="/accounts/driver-payments" className="btn btn-secondary">
              Driver payments
            </Link>
            <Link to="/accounts/driver-payout" className="btn btn-secondary">
              Driver payout
            </Link>
            <Link to="/accounts/payment-details" className="btn btn-secondary">
              Payment details
            </Link>
          </div>
        }
      />

      <form onSubmit={runSearch} className="card p-4 mb-4">
        <p className="text-[13px] font-medium mb-2">Search trip</p>
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Name, phone, lead ID, or travel date (YYYY-MM-DD)…"
            className="flex-1 min-w-0"
          />
          <div className="flex gap-2 shrink-0">
            <button type="submit" className="btn btn-primary" disabled={searching}>
              <Search size={14} /> {searching ? 'Searching…' : 'Search'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setQuery('')
                setResults([])
                setSelected(null)
              }}
            >
              <RefreshCw size={14} /> Clear
            </button>
          </div>
        </div>
      </form>

      {results.length ? (
        <div className="card overflow-hidden mb-4">
          <div className="px-4 py-2.5 border-b border-border text-[13px] font-medium bg-surface-muted">
            Select trip ({results.length})
          </div>
          <div className="overflow-x-auto overflow-y-auto max-h-[280px]">
            <table className="w-full text-left min-w-[720px]">
              <thead className="sticky top-0 z-[1] bg-surface-muted">
                <tr className="border-b border-border text-[11px] uppercase text-text-secondary">
                  <th className="px-3 py-2 font-medium">Lead</th>
                  <th className="px-3 py-2 font-medium">Customer</th>
                  <th className="px-3 py-2 font-medium">Travel</th>
                  <th className="px-3 py-2 font-medium">Fare / Balance</th>
                  <th className="px-3 py-2 font-medium">Driver</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => {
                  const active = selected?.leadCode === r.leadCode
                  return (
                    <tr
                      key={r.leadCode}
                      role="button"
                      tabIndex={0}
                      onClick={() => pickTrip(r)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          pickTrip(r)
                        }
                      }}
                      className={`border-b border-border last:border-0 cursor-pointer ${
                        active ? 'bg-primary/5 ring-1 ring-inset ring-primary/20' : 'hover:bg-surface-muted'
                      }`}
                    >
                      <td className="px-3 py-2 text-[12px]">
                        <p className="font-medium text-primary">{r.leadUniqueId || r.leadCode}</p>
                        <CustomerTypeBadge type={r.customerType} size="sm" />
                      </td>
                      <td className="px-3 py-2 text-[12px]">
                        <p>{r.name}</p>
                        <p className="text-[10px] text-text-secondary">{r.phone}</p>
                      </td>
                      <td className="px-3 py-2 text-[12px] whitespace-nowrap">
                        {formatTravelRange(r.travelDate, r.travelEndDate)}
                      </td>
                      <td className="px-3 py-2 text-[12px]">
                        <p>{formatCurrency(r.booking?.totalAmount)}</p>
                        <p className="text-[10px] text-danger">
                          Bal {formatCurrency(r.booking?.balance)}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-[12px]">{r.booking?.driver?.name || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {selected && summary ? (
        <>
          <div className="card p-4 mb-4">
            <p className="text-[13px] font-semibold mb-3">Booking details</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 text-[12px]">
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Booking No</p>
                <p className="font-medium">{summary.bookingNo}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Customer</p>
                <p className="font-medium">{summary.customer}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-[10px] uppercase text-text-secondary">Journey</p>
                <p className="font-medium truncate" title={summary.journey}>
                  {summary.journey}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Journey date</p>
                <p className="font-medium">{summary.journeyDate}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Final fare</p>
                <p className="font-medium">{formatCurrency(summary.finalFare)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Total paid</p>
                <p className="font-medium text-emerald-700">{formatCurrency(summary.totalPaid)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Balance</p>
                <p className="font-medium text-danger">{formatCurrency(summary.balance)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Payment status</p>
                <p className="font-medium">{summary.paymentStatus}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Driver / share</p>
                <p className="font-medium">
                  {summary.driverName} · {formatCurrency(summary.driverFare)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Our commission</p>
                <p className="font-medium">{formatCurrency(summary.commission)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Without GST / GST</p>
                <p className="font-medium">
                  {formatCurrency(summary.withoutGst)} / {formatCurrency(summary.gst)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Driver payout owed</p>
                <p className="font-medium">{formatCurrency(summary.payoutOwed)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Payout paid / pending</p>
                <p className="font-medium">
                  {formatCurrency(summary.payoutPaid)} /{' '}
                  <span className="text-danger">{formatCurrency(summary.payoutPending)}</span>
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Payout status</p>
                <p className="font-medium">{summary.payoutStatus}</p>
              </div>
            </div>
          </div>

          <div className="card overflow-hidden mb-4">
            <div className="px-4 py-2.5 border-b border-border text-[13px] font-medium bg-surface-muted flex flex-wrap items-center justify-between gap-2">
              <span>Payment entries ({payEntries.length})</span>
              <span className="text-[12px] font-normal flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  Customer pending{' '}
                  <span className="font-semibold text-danger tabular-nums">
                    {formatCurrency(
                      payPending != null ? payPending : summary.balance
                    )}
                  </span>
                </span>
                <span>
                  Driver payout pending{' '}
                  <span className="font-semibold text-danger tabular-nums">
                    {formatCurrency(summary.payoutPending)}
                  </span>
                </span>
              </span>
            </div>
            {payEntries.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left min-w-[1280px]">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase text-text-secondary">
                      <th className="px-3 py-2 font-medium">Party type</th>
                      <th className="px-3 py-2 font-medium">Payment date time</th>
                      <th className="px-3 py-2 font-medium">Transaction status</th>
                      <th className="px-3 py-2 font-medium">Payment status</th>
                      <th className="px-3 py-2 font-medium">Payment mode</th>
                      <th className="px-3 py-2 font-medium">Payment received</th>
                      <th className="px-3 py-2 font-medium">Payment paid</th>
                      <th className="px-3 py-2 font-medium">Reference / UTR / Txn ID</th>
                      <th className="px-3 py-2 font-medium">Proof payment</th>
                      <th className="px-3 py-2 font-medium">Remark</th>
                      <th className="px-3 py-2 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {payEntries.map((p, idx) => {
                      const canEdit = entryEditable(p)
                      const countdown = formatEditCountdown(p.createdAt, nowMs)
                      const isAdminEditor =
                        isSuperAdmin || String(user?.role || '').toUpperCase() === 'ADMIN'
                      const isDriverParty = String(p.paidTo || '').toUpperCase() === 'DRIVER'
                      const partyLabel = isDriverParty ? 'Vendor (Driver)' : 'Customer'
                      const partyName = isDriverParty
                        ? p.driverName || p.vendorName || ''
                        : selected?.name || ''
                      const payStatus = String(p.paymentType || '').toUpperCase()
                      const payStatusLabel =
                        payStatus === 'HALF' || payStatus === 'ADVANCE'
                          ? 'Half'
                          : payStatus === 'FULL'
                            ? 'Full'
                            : payStatus === 'PARTIAL'
                              ? 'Partial'
                              : payStatus || '—'
                      const proofUrl = p.proof?.url || ''
                      return (
                        <tr
                          key={`${p.kind || 'PAYMENT'}-${p.id || p._id || idx}`}
                          className="border-b border-border last:border-0 text-[12px]"
                        >
                          <td className="px-3 py-2">
                            <p className="font-medium">{partyLabel}</p>
                            {partyName ? (
                              <p className="text-[10px] text-text-secondary truncate max-w-[140px]" title={partyName}>
                                {partyName}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {formatDateTime(p.createdAt || p.paymentDate) || '—'}
                          </td>
                          <td className="px-3 py-2">
                            {p.isVoid ? (
                              <span className="text-danger font-medium">Unpaid</span>
                            ) : (
                              <span className="text-emerald-700 font-medium">Paid</span>
                            )}
                          </td>
                          <td className="px-3 py-2">{payStatusLabel}</td>
                          <td className="px-3 py-2">{p.paymentMethod || '—'}</td>
                          <td className="px-3 py-2 font-semibold tabular-nums">
                            {isDriverParty ? '—' : formatCurrency(p.amount)}
                          </td>
                          <td className="px-3 py-2 font-semibold tabular-nums">
                            {isDriverParty ? formatCurrency(p.amount) : '—'}
                          </td>
                          <td className="px-3 py-2 break-all max-w-[140px]">
                            {p.transactionReference || '—'}
                          </td>
                          <td className="px-3 py-2">
                            {proofUrl ? (
                              <a
                                href={proofUrl}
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
                          <td
                            className="px-3 py-2 text-text-secondary max-w-[140px] truncate"
                            title={p.notes || ''}
                          >
                            {p.notes || '—'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex flex-col items-end gap-0.5">
                              {countdown ? (
                                <span
                                  className="text-[10px] font-medium tabular-nums text-amber-700"
                                  title="Edit window remaining"
                                >
                                  {countdown}
                                </span>
                              ) : (
                                <span className="text-[10px] text-text-secondary">
                                  {isAdminEditor ? 'Admin only' : 'Expired'}
                                </span>
                              )}
                              {canEdit ? (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => openEditEntry(p)}
                                  title={
                                    countdown
                                      ? `Edit · ${countdown} left`
                                      : 'Edit (admin)'
                                  }
                                >
                                  <Pencil size={12} /> Edit
                                </button>
                              ) : (
                                <span className="text-[10px] text-text-secondary">Locked</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-4 py-3 text-[12px] text-text-secondary">
                {payLoading ? 'Loading entries…' : 'No payment entries on this lead yet.'}
              </p>
            )}
          </div>

          <form onSubmit={handleSave} className="card overflow-hidden mb-4">
            <div className="px-4 py-2.5 bg-emerald-700 text-white text-[13px] font-semibold flex items-center justify-between">
              <span>Add payment</span>
              <span className="text-[11px] font-normal opacity-90">
                Lead {selected.leadUniqueId || selected.leadCode}
              </span>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FormField
                label="Party type"
                required
                helper="Customer = collection. Vendor (Driver) = driver payout."
              >
                <select
                  className="form-input"
                  value={form.paidFrom}
                  onChange={(e) => {
                    const paidFrom = e.target.value
                    setForm((f) => ({
                      ...f,
                      paidFrom,
                      amount:
                        paidFrom === 'DRIVER'
                          ? payoutPendingOf(selected) > 0
                            ? String(payoutPendingOf(selected))
                            : ''
                          : Number(selected.booking?.balance) > 0
                            ? String(selected.booking.balance)
                            : '',
                      driverId:
                        paidFrom === 'DRIVER'
                          ? f.driverId || selected.booking?.driver?.id || ''
                          : '',
                    }))
                  }}
                >
                  <option value="CUSTOMER">Customer</option>
                  <option value="DRIVER">Vendor (Driver)</option>
                </select>
              </FormField>
              <FormField label="Payment date time" required>
                <input
                  type="datetime-local"
                  className="form-input"
                  value={form.paymentDate}
                  onChange={(e) => setForm((f) => ({ ...f, paymentDate: e.target.value }))}
                  required
                />
              </FormField>
              <FormField label="Transaction status">
                <select
                  className="form-input"
                  value={form.transactionStatus || 'PAID'}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, transactionStatus: e.target.value }))
                  }
                >
                  <option value="PAID">Paid</option>
                  <option value="UNPAID">Unpaid</option>
                </select>
              </FormField>

              <FormField label="Payment status">
                <select
                  className="form-input"
                  value={form.paymentType}
                  onChange={(e) => setForm((f) => ({ ...f, paymentType: e.target.value }))}
                >
                  {TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Payment mode">
                <select
                  className="form-input"
                  value={form.paymentMethod}
                  onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                >
                  {PAYMENT_METHOD_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField
                label="Payment received (₹)"
                required={form.paidFrom !== 'DRIVER'}
                helper={form.paidFrom === 'DRIVER' ? 'For customer collection' : ''}
              >
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="form-input"
                  value={form.paidFrom === 'DRIVER' ? '' : form.amount}
                  disabled={form.paidFrom === 'DRIVER'}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  required={form.paidFrom !== 'DRIVER'}
                />
              </FormField>
              <FormField
                label="Payment paid (₹)"
                required={form.paidFrom === 'DRIVER'}
                helper={
                  form.paidFrom === 'DRIVER'
                    ? `Payout pending max ${formatCurrency(payoutPendingOf(selected))}`
                    : 'Select Vendor (Driver) to record a payout'
                }
              >
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="form-input"
                  value={form.paidFrom === 'DRIVER' ? form.amount : ''}
                  disabled={form.paidFrom !== 'DRIVER'}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  required={form.paidFrom === 'DRIVER'}
                />
              </FormField>

              {form.paidFrom === 'DRIVER' ? (
                <FormField
                  label="Driver"
                  className="sm:col-span-2"
                  helper={
                    selected.booking?.driver?.id
                      ? 'Payout goes to the driver assigned on this trip'
                      : 'Assign a driver to this trip first'
                  }
                >
                  <input
                    className="form-input"
                    value={
                      selected.booking?.driver?.name
                        ? `${selected.booking.driver.name}${
                            selected.booking.driver.phone
                              ? ` · ${selected.booking.driver.phone}`
                              : ''
                          }`
                        : 'No driver assigned'
                    }
                    readOnly
                    disabled
                  />
                </FormField>
              ) : null}

              <FormField label="Reference / UTR / Txn ID">
                <input
                  className="form-input"
                  value={form.transactionReference}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, transactionReference: e.target.value }))
                  }
                  placeholder="Txn / UTR"
                />
              </FormField>
              <FormField label="Proof payment">
                <div className="flex gap-2 items-center">
                  <input
                    ref={proofInputRef}
                    type="file"
                    accept="image/*,.pdf"
                    className="form-input flex-1 min-w-0"
                    onChange={(e) =>
                      setForm((f) => ({ ...f, proofFile: e.target.files?.[0] || null }))
                    }
                  />
                  {form.proofFile ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm shrink-0"
                      onClick={clearProof}
                      title="Remove file"
                    >
                      <X size={14} /> Remove
                    </button>
                  ) : null}
                </div>
                {form.proofFile ? (
                  <p className="text-[11px] text-text-secondary mt-1 truncate" title={form.proofFile.name}>
                    {form.proofFile.name}
                  </p>
                ) : null}
              </FormField>
              <FormField label="Remark" className="sm:col-span-2 lg:col-span-3">
                <textarea
                  className="form-input min-h-[80px]"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Write remark or note…"
                />
              </FormField>
            </div>
            <div className="px-4 pb-4 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => {
                  setSelected(null)
                  setPayEntries([])
                  setPayPending(null)
                  setForm(emptyForm())
                }}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save payment'}
              </button>
            </div>
          </form>
        </>
      ) : !results.length && !searching ? (
        <EmptyState
          title="Select a trip"
          description="Search above and pick a trip to open the Add payment form."
        />
      ) : null}

      <Modal
        open={Boolean(editTarget && editForm)}
        onClose={() => {
          if (editBusy) return
          setEditTarget(null)
          setEditForm(null)
        }}
        title={editTarget?.kind === 'PAYOUT' ? 'Edit driver payout' : 'Edit payment entry'}
        size="md"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={editBusy}
              onClick={() => {
                setEditTarget(null)
                setEditForm(null)
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={editBusy}
              onClick={saveEditEntry}
            >
              {editBusy ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        {editForm ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField
              label="Party type"
              helper={
                editTarget?.kind === 'PAYOUT'
                  ? 'Driver payout entry'
                  : undefined
              }
            >
              <select
                className="form-input"
                value={editForm.paidTo === 'DRIVER' ? 'DRIVER' : 'COMPANY'}
                disabled={editTarget?.kind === 'PAYOUT'}
                onChange={(e) =>
                  setEditForm((f) => ({
                    ...f,
                    paidTo: e.target.value === 'DRIVER' ? 'DRIVER' : 'COMPANY',
                  }))
                }
              >
                <option value="COMPANY">Customer</option>
                <option value="DRIVER">Vendor (Driver)</option>
              </select>
            </FormField>
            <FormField label="Payment date time">
              <input
                type="datetime-local"
                className="form-input"
                value={editForm.paymentDate}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, paymentDate: e.target.value }))
                }
              />
            </FormField>
            <FormField label="Transaction status">
              <input className="form-input" value="Paid" readOnly disabled />
            </FormField>
            <FormField label="Payment status">
              <select
                className="form-input"
                value={editForm.paymentType}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, paymentType: e.target.value }))
                }
              >
                {TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Payment mode">
              <select
                className="form-input"
                value={editForm.paymentMethod}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, paymentMethod: e.target.value }))
                }
              >
                {PAYMENT_METHOD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              label={
                editForm.paidTo === 'DRIVER' ? 'Payment paid (₹)' : 'Payment received (₹)'
              }
              required
            >
              <input
                type="number"
                min={0}
                step="0.01"
                className="form-input"
                value={editForm.amount}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, amount: e.target.value }))
                }
              />
            </FormField>
            <FormField label="Reference / UTR / Txn ID">
              <input
                className="form-input"
                value={editForm.transactionReference}
                onChange={(e) =>
                  setEditForm((f) => ({
                    ...f,
                    transactionReference: e.target.value,
                  }))
                }
              />
            </FormField>
            <FormField label="Remark" className="sm:col-span-2">
              <textarea
                className="form-input min-h-[70px]"
                value={editForm.notes}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, notes: e.target.value }))
                }
              />
            </FormField>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
