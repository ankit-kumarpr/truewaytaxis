import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Pencil, RefreshCw, Save, Search, X } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import FormField from '../../components/ui/FormField'
import EmptyState from '../../components/ui/EmptyState'
import SearchInput from '../../components/ui/SearchInput'
import CustomerTypeBadge from '../../components/ui/CustomerTypeBadge'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  searchPayableTrips,
  buildDriverPayoutFormData,
  recordDriverPayout,
  updateDriverPayoutEntry,
} from '../../api/accounts'
import { PAYMENT_METHOD_OPTIONS } from '../../api/payments'
import { formatCurrency, formatTravelRange } from '../../utils/format'

const TYPE_OPTIONS = [
  { value: 'FULL', label: 'Full' },
  { value: 'HALF', label: 'Half' },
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

const emptyForm = () => ({
  amount: '',
  payoutType: 'FULL',
  method: 'UPI',
  reference: '',
  notes: '',
  paymentDate: new Date().toISOString().slice(0, 10),
  proofFile: null,
})

function payoutBadge(status) {
  const s = String(status || 'UNPAID').toUpperCase()
  if (s === 'PAID') return 'bg-emerald-100 text-emerald-800'
  if (s === 'PARTIAL') return 'bg-amber-100 text-amber-900'
  return 'bg-rose-100 text-rose-800'
}

function suggestAmount(pending, type) {
  const p = Number(pending) || 0
  if (!(p > 0)) return ''
  if (type === 'HALF') return String(Math.round((p / 2) * 100) / 100)
  return String(p)
}

export default function DriverPayout() {
  const { user, isSuperAdmin } = useAuth()
  const isAdmin =
    Boolean(isSuperAdmin) || String(user?.role || '').toUpperCase() === 'ADMIN'
  const { addToast } = useToast()
  const [searchParams] = useSearchParams()

  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState([])
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [editingEntryId, setEditingEntryId] = useState(null)
  const [existingProof, setExistingProof] = useState(null)
  const [saving, setSaving] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const proofInputRef = useRef(null)
  const autoSearched = useRef('')

  const payout = selected?.booking?.driverPayout
  const historyRaw = Array.isArray(payout?.history) ? payout.history : []
  // Chronological running paid / left, then newest-first for the table
  const historyWithRunning = (() => {
    const owed = Number(payout?.owed) || 0
    let paidRun = 0
    const chrono = [...historyRaw].sort((a, b) => {
      const ta = new Date(a.createdAt || a.paymentDate || 0).getTime()
      const tb = new Date(b.createdAt || b.paymentDate || 0).getTime()
      return ta - tb
    })
    const tagged = chrono.map((h) => {
      paidRun = Math.round((paidRun + (Number(h.amount) || 0)) * 100) / 100
      return {
        ...h,
        paidAfter: paidRun,
        pendingAfter: Math.max(0, Math.round((owed - paidRun) * 100) / 100),
      }
    })
    return tagged.reverse()
  })()
  const history = historyWithRunning
  const isFullyPaid =
    payout?.status === 'PAID' || (payout?.owed > 0 && payout?.pending <= 0)

  useEffect(() => {
    if (!history.length) return undefined
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [history.length])

  const clearProof = () => {
    setForm((f) => ({ ...f, proofFile: null }))
    if (proofInputRef.current) proofInputRef.current.value = ''
  }

  const resetForm = (overrides = {}) => {
    if (proofInputRef.current) proofInputRef.current.value = ''
    setEditingEntryId(null)
    setExistingProof(null)
    setForm({ ...emptyForm(), ...overrides })
  }

  const entryEditable = (h) => {
    if (isAdmin) return true
    const created = h?.createdAt ? new Date(h.createdAt).getTime() : 0
    if (!created || nowMs - created > EDIT_WINDOW_MS) return false
    const byId = String(h?.recordedBy?.id || '')
    const me = String(user?.id || user?._id || '')
    return Boolean(byId && me && byId === me)
  }

  const runSearch = async (e, overrideQuery) => {
    e?.preventDefault?.()
    const raw = String(overrideQuery ?? query).trim()
    if (!raw) {
      addToast('Enter name, phone, lead ID, or travel date', 'warning')
      return
    }
    setQuery(raw)
    setSearching(true)
    setSelected(null)
    resetForm()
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

  useEffect(() => {
    const q = (searchParams.get('q') || '').trim()
    if (!q || autoSearched.current === q) return
    autoSearched.current = q
    runSearch(null, q)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot from URL
  }, [searchParams])

  const pickTrip = (row) => {
    setSelected(row)
    const p = row.booking?.driverPayout
    const pending = p?.pending ?? 0
    resetForm({
      payoutType: 'FULL',
      amount: suggestAmount(pending, 'FULL'),
    })
  }

  const refreshSelected = async () => {
    if (!selected?.leadUniqueId && !selected?.name) return
    try {
      const json = await searchPayableTrips({
        leadId: selected.leadUniqueId || undefined,
        search: selected.leadUniqueId ? undefined : selected.name,
        limit: 10,
      })
      const rows = Array.isArray(json.data) ? json.data : []
      const match =
        rows.find((r) => r.leadCode === selected.leadCode) || rows[0] || null
      if (match) {
        setSelected(match)
        setResults((prev) =>
          prev.map((r) => (r.leadCode === match.leadCode ? match : r))
        )
      }
    } catch {
      /* ignore */
    }
  }

  const startEdit = (entry) => {
    if (!entry?.id) return
    if (!entryEditable(entry)) {
      addToast(
        entry?.editWindowOpen
          ? 'Only the person who created this entry can edit it within 1 hour'
          : 'After 1 hour, only an admin can edit this entry',
        'warning'
      )
      return
    }
    if (proofInputRef.current) proofInputRef.current.value = ''
    setEditingEntryId(entry.id)
    setExistingProof(
      entry.proofUrl
        ? { url: entry.proofUrl, name: entry.proofName || 'Proof' }
        : null
    )
    setForm({
      amount: String(entry.amount ?? ''),
      payoutType: entry.payoutType || 'PARTIAL',
      method: entry.method || 'UPI',
      reference: entry.reference || '',
      notes: entry.notes || '',
      paymentDate: entry.paymentDate || new Date().toISOString().slice(0, 10),
      proofFile: null,
    })
  }

  const cancelEdit = () => {
    const pending = payout?.pending ?? 0
    resetForm({
      payoutType: 'FULL',
      amount: suggestAmount(pending, 'FULL'),
    })
  }

  const handleTypeChange = (type) => {
    setForm((f) => {
      const next = { ...f, payoutType: type }
      if (!editingEntryId) {
        next.amount = suggestAmount(payout?.pending, type)
      }
      return next
    })
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (!selected?.leadCode || !selected?.booking?.id) {
      addToast('Select a trip first', 'warning')
      return
    }

    const amount = Number(form.amount)
    if (!(amount > 0)) {
      addToast('Valid amount required', 'warning')
      return
    }

    const isEdit = Boolean(editingEntryId)
    if (!isEdit) {
      if (isFullyPaid) {
        addToast(
          'Driver amount is already fully paid — edit an existing entry instead',
          'error'
        )
        return
      }
    }

    setSaving(true)
    try {
      const payload = buildDriverPayoutFormData({
        leadCode: selected.leadCode,
        amount,
        method: form.method,
        payoutType: form.payoutType,
        reference: form.reference,
        notes: form.notes,
        paymentDate: form.paymentDate,
        proofFile: form.proofFile || undefined,
      })

      const json = isEdit
        ? await updateDriverPayoutEntry(selected.booking.id, editingEntryId, payload)
        : await recordDriverPayout(payload)

      addToast(json.message || (isEdit ? 'Entry updated' : 'Payout saved'), 'success')
      resetForm({
        payoutType: 'FULL',
        amount: '',
      })
      await refreshSelected()
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  const canAddNew = Boolean(selected?.booking) && !isFullyPaid && !editingEntryId
  const canEditForm = Boolean(selected?.booking) && Boolean(editingEntryId)
  const showForm = canAddNew || canEditForm

  return (
    <div>
      <PageHeader
        title="Driver payout"
        subtitle="Company → Driver: half/full/partial entries. Creator can edit for 1 hour; after that only admin."
        actions={
          <div className="flex gap-2 flex-wrap">
            <Link to="/accounts/driver-payments" className="btn btn-secondary">
              Driver payments list
            </Link>
            <Link to="/accounts/add-payment" className="btn btn-primary">
              + Add payment
            </Link>
            <Link to="/accounts/payment-details" className="btn btn-secondary">
              Payment details
            </Link>
          </div>
        }
      />

      <form onSubmit={runSearch} className="card p-4 mb-4">
        <p className="text-[13px] font-medium mb-2">Search trip</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Name, phone, lead ID, or YYYY-MM-DD…"
            className="flex-1 min-w-0"
          />
          <div className="flex gap-2 shrink-0">
            <button type="submit" className="btn btn-primary" disabled={searching}>
              <Search size={14} /> {searching ? '…' : 'Search'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setQuery('')
                setResults([])
                setSelected(null)
                resetForm()
              }}
            >
              <RefreshCw size={14} />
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
            <table className="w-full text-left min-w-[800px]">
              <thead className="sticky top-0 z-[1] bg-surface-muted">
                <tr className="border-b border-border text-[11px] uppercase text-text-secondary">
                  <th className="px-3 py-2 font-medium">Lead</th>
                  <th className="px-3 py-2 font-medium">Customer</th>
                  <th className="px-3 py-2 font-medium">Travel</th>
                  <th className="px-3 py-2 font-medium">Driver</th>
                  <th className="px-3 py-2 font-medium">Payout</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {results.map((r) => {
                  const p = r.booking?.driverPayout
                  const active = selected?.leadCode === r.leadCode
                  return (
                    <tr
                      key={r.leadCode}
                      className={`border-b border-border last:border-0 ${
                        active ? 'bg-primary/5' : 'hover:bg-surface-muted'
                      }`}
                    >
                      <td className="px-3 py-2 text-[12px]">
                        <p className="font-medium text-primary">{r.leadUniqueId}</p>
                        <CustomerTypeBadge type={r.customerType} size="sm" />
                      </td>
                      <td className="px-3 py-2 text-[12px]">
                        <p>{r.name}</p>
                        <p className="text-[10px] text-text-secondary">{r.phone}</p>
                      </td>
                      <td className="px-3 py-2 text-[12px] whitespace-nowrap">
                        {formatTravelRange(r.travelDate, r.travelEndDate)}
                      </td>
                      <td className="px-3 py-2 text-[12px]">{r.booking?.driver?.name || '—'}</td>
                      <td className="px-3 py-2 text-[12px]">
                        <span
                          className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold ${payoutBadge(
                            p?.status
                          )}`}
                        >
                          {p?.status || 'UNPAID'}
                        </span>
                        <p className="text-[10px] text-text-secondary mt-0.5">
                          Paid {formatCurrency(p?.paid)} / {formatCurrency(p?.owed)}
                        </p>
                        <p className="text-[10px] text-danger tabular-nums">
                          Left {formatCurrency(p?.pending)}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => pickTrip(r)}
                        >
                          {active ? 'Selected' : 'Select'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {selected?.booking ? (
        <>
          <div className="card p-4 mb-4">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <p className="text-[13px] font-semibold">Trip payout summary</p>
                <p className="text-[12px] text-text-secondary">
                  {selected.leadUniqueId} · {selected.name} ·{' '}
                  {selected.booking.driver?.name || 'No driver'}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold ${payoutBadge(
                  payout?.status
                )}`}
              >
                {payout?.status || 'UNPAID'}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-[12px]">
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Driver total</p>
                <p className="font-semibold tabular-nums">
                  {formatCurrency(
                    payout?.driverTotal ??
                      (Number(payout?.baseFare) || 0) + (Number(payout?.extras) || 0)
                  )}
                </p>
                <p className="text-[10px] text-text-secondary tabular-nums mt-0.5">
                  Base {formatCurrency(payout?.baseFare)}
                  {(Number(payout?.extras) || 0) > 0
                    ? ` + extras ${formatCurrency(payout?.extras)}`
                    : ''}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Advance given</p>
                <p className="font-semibold tabular-nums">{formatCurrency(payout?.advance)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Company owed</p>
                <p className="font-semibold tabular-nums">{formatCurrency(payout?.owed)}</p>
                <p className="text-[10px] text-text-secondary mt-0.5">Total − advance</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Paid by company</p>
                <p className="font-semibold text-emerald-700 tabular-nums">
                  {formatCurrency(payout?.paid)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Pending</p>
                <p className="font-semibold text-danger tabular-nums">
                  {formatCurrency(payout?.pending)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-text-secondary">Last payout</p>
                <p className="font-medium">
                  {payout?.lastAt
                    ? new Date(payout.lastAt).toLocaleDateString('en-IN')
                    : '—'}
                </p>
                <p className="text-[10px] text-text-secondary">{payout?.lastMethod || ''}</p>
              </div>
            </div>
          </div>

          <div className="card overflow-hidden mb-4">
            <div className="px-4 py-2.5 border-b border-border bg-surface-muted space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold">
                  Driver payment entries ({history.length})
                </p>
                <p className="text-[11px] text-text-secondary">
                  1h edit window, then admin only
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                <div className="rounded-md border border-border bg-white px-3 py-2">
                  <p className="text-[10px] uppercase text-text-secondary">Company owed</p>
                  <p className="font-semibold tabular-nums">{formatCurrency(payout?.owed)}</p>
                </div>
                <div className="rounded-md border border-border bg-white px-3 py-2">
                  <p className="text-[10px] uppercase text-text-secondary">Paid so far</p>
                  <p className="font-semibold text-emerald-700 tabular-nums">
                    {formatCurrency(payout?.paid)}
                  </p>
                </div>
                <div className="rounded-md border border-border bg-white px-3 py-2 col-span-2 sm:col-span-1">
                  <p className="text-[10px] uppercase text-text-secondary">Pending left</p>
                  <p className="font-semibold text-danger tabular-nums">
                    {formatCurrency(payout?.pending)}
                  </p>
                </div>
              </div>
            </div>
            {history.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left min-w-[980px]">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase text-text-secondary">
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Amount</th>
                      <th className="px-3 py-2 font-medium">Paid after</th>
                      <th className="px-3 py-2 font-medium">Left after</th>
                      <th className="px-3 py-2 font-medium">Type</th>
                      <th className="px-3 py-2 font-medium">Mode</th>
                      <th className="px-3 py-2 font-medium">By</th>
                      <th className="px-3 py-2 font-medium">Reference</th>
                      <th className="px-3 py-2 font-medium">Notes</th>
                      <th className="px-3 py-2 font-medium">Proof</th>
                      <th className="px-3 py-2 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => {
                      const active = editingEntryId === h.id
                      const canEdit = entryEditable(h)
                      const countdown = formatEditCountdown(h.createdAt, nowMs)
                      return (
                        <tr
                          key={h.id || `${h.createdAt}-${h.amount}`}
                          className={`border-b border-border last:border-0 text-[12px] ${
                            active ? 'bg-primary/5' : ''
                          }`}
                        >
                          <td className="px-3 py-2 whitespace-nowrap">
                            {h.paymentDate || '—'}
                          </td>
                          <td className="px-3 py-2 font-semibold tabular-nums">
                            {formatCurrency(h.amount)}
                          </td>
                          <td className="px-3 py-2 font-medium text-emerald-700 tabular-nums">
                            {formatCurrency(h.paidAfter)}
                          </td>
                          <td className="px-3 py-2 font-medium text-danger tabular-nums">
                            {formatCurrency(h.pendingAfter)}
                          </td>
                          <td className="px-3 py-2">{h.payoutType || '—'}</td>
                          <td className="px-3 py-2">{h.method || '—'}</td>
                          <td className="px-3 py-2">{h.recordedBy?.name || '—'}</td>
                          <td className="px-3 py-2 break-all max-w-[120px]">
                            {h.reference || '—'}
                          </td>
                          <td
                            className="px-3 py-2 text-text-secondary max-w-[140px] truncate"
                            title={h.notes || ''}
                          >
                            {h.notes || '—'}
                          </td>
                          <td className="px-3 py-2">
                            {h.proofUrl ? (
                              <a
                                href={h.proofUrl}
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
                                  {isAdmin ? 'Admin only' : 'Expired'}
                                </span>
                              )}
                              {canEdit ? (
                                <button
                                  type="button"
                                  className={`btn btn-sm ${
                                    active ? 'btn-primary' : 'btn-secondary'
                                  }`}
                                  onClick={() => (active ? cancelEdit() : startEdit(h))}
                                  title={
                                    countdown
                                      ? `Edit · ${countdown} left`
                                      : 'Edit (admin)'
                                  }
                                >
                                  <Pencil size={12} /> {active ? 'Editing' : 'Edit'}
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
                No company → driver payouts recorded for this trip yet.
              </p>
            )}
          </div>

          {showForm ? (
            <form onSubmit={handleSave} className="card overflow-hidden mb-4">
              <div
                className={`px-4 py-2.5 text-white text-[13px] font-semibold flex flex-wrap items-center justify-between gap-2 ${
                  editingEntryId ? 'bg-amber-700' : 'bg-emerald-700'
                }`}
              >
                <span>
                  {editingEntryId
                    ? 'Edit payout entry'
                    : 'Record Company → Driver payout'}
                </span>
                {editingEntryId ? (
                  <button
                    type="button"
                    className="btn btn-sm bg-white/15 text-white border-white/20 hover:bg-white/25"
                    onClick={cancelEdit}
                  >
                    Cancel edit
                  </button>
                ) : (
                  <span className="text-[11px] font-normal opacity-90">
                    Pending {formatCurrency(payout?.pending)}
                  </span>
                )}
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <FormField label="Amount paid to driver (₹)" required>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="form-input"
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                    required
                  />
                </FormField>
                <FormField label="Type">
                  <select
                    className="form-input"
                    value={form.payoutType}
                    onChange={(e) => handleTypeChange(e.target.value)}
                  >
                    {TYPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Mode">
                  <select
                    className="form-input"
                    value={form.method}
                    onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}
                  >
                    {PAYMENT_METHOD_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Date">
                  <input
                    type="date"
                    className="form-input"
                    value={form.paymentDate}
                    onChange={(e) => setForm((f) => ({ ...f, paymentDate: e.target.value }))}
                  />
                </FormField>
                <FormField label="Reference">
                  <input
                    className="form-input"
                    value={form.reference}
                    onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
                    placeholder="UTR / txn"
                  />
                </FormField>
                <FormField label="Notes">
                  <input
                    className="form-input"
                    value={form.notes}
                    onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                    placeholder="Optional"
                  />
                </FormField>
                <FormField label="Payment proof" className="sm:col-span-2 lg:col-span-3">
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
                  <p className="text-[11px] text-text-secondary mt-1">
                    Optional — image or PDF
                    {form.proofFile ? (
                      <span className="ml-1 truncate" title={form.proofFile.name}>
                        · {form.proofFile.name}
                      </span>
                    ) : existingProof?.url && editingEntryId ? (
                      <span className="ml-1">
                        · Current:{' '}
                        <a
                          href={existingProof.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary hover:underline"
                        >
                          {existingProof.name}
                        </a>
                      </span>
                    ) : null}
                  </p>
                </FormField>
              </div>
              <div className="px-4 pb-4 flex justify-end">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Save size={14} />{' '}
                  {saving ? 'Saving…' : editingEntryId ? 'Update entry' : 'Save payout'}
                </button>
              </div>
            </form>
          ) : isFullyPaid && !editingEntryId ? (
            <div className="card p-4 mb-4 text-[13px] text-text-secondary">
              <p className="font-medium text-text">Driver amount fully paid</p>
              <p>
                No new payout entry. Existing entries: creator can edit within 1 hour;
                after that only admin.
              </p>
            </div>
          ) : null}
        </>
      ) : !results.length && !searching ? (
        <EmptyState
          title="Select a trip"
          description="Search and pick a trip to manage driver owed / paid / pending."
        />
      ) : null}
    </div>
  )
}
