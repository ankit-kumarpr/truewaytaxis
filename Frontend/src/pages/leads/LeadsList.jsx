import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  CalendarClock,
  ChevronDown,
  Download,
  Eye,
  FileText,
  Filter,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserPlus,
} from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusBadge from '../../components/ui/StatusBadge'
import ActionMenu from '../../components/ui/ActionMenu'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import BookingRowDetailsModal from '../../components/ui/BookingRowDetailsModal'
import DriverFareFields, {
  driverFareBodyFromForm,
  driverFareDeficit,
  driverFareOverConfirmMessage,
  isDriverFareOverTotal,
  completeFareFromRow,
  moneyToInput,
  resolveBookingTotalFare,
} from '../../components/ui/DriverFareFields'
import { hydrateOtherChargeItems } from '../../utils/otherCharges'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listLeads,
  deleteLead,
  convertLead,
  getLeadStats,
  changeLeadStatus,
  assignFleet,
  completeTrip,
  createInvoice,
  exportLeadsExcel,
  exportLeadsPdf,
  LEAD_SOURCES,
  LEAD_STATUSES,
} from '../../api/leads'
import { CUSTOMER_TYPES } from '../../api/customers'
import CustomerTypeBadge, { customerTypeLabel } from '../../components/ui/CustomerTypeBadge'
import { listTripTypes } from '../../api/tripTypes'
import { listVendors } from '../../api/vendors'
import { listDrivers } from '../../api/drivers'
import { listVehicles } from '../../api/vehicles'
import { formatCurrency, formatDate, formatTravelRange } from '../../utils/format'

const ASSIGNED_STATUS_CSV = 'ASSIGNED,TRIP_STARTED'
const QUOTATION_STATUS_CSV = 'QUOTATION_SENT,QUOTATION_ACCEPTED'
const OTHER_VENDOR = '__other__'

function listViewLabel(view) {
  if (view === 'quotation') return 'Inquiry'
  if (view === 'unassigned') return 'Unassigned'
  if (view === 'assigned') return 'Assigned'
  if (view === 'completed') return 'Completed'
  return 'All leads'
}

function ListViewMenu({ value, canCreate, onChange, onCreate }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  const pick = (next) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <div ref={rootRef} className="relative w-[170px]">
      <button
        type="button"
        className="form-input w-full text-left appearance-none pr-8 cursor-pointer"
        aria-label="List"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {listViewLabel(value)}
      </button>
      <ChevronDown
        size={14}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none"
      />
      {open ? (
        <div className="absolute z-20 mt-1 w-full min-w-[180px] rounded-lg border border-border bg-white py-1 shadow-lg">
          <button
            type="button"
            className={`w-full px-3 py-1.5 text-left text-[13px] hover:bg-surface-muted ${
              !value || value === 'All' ? 'font-semibold text-primary' : ''
            }`}
            onClick={() => pick('All')}
          >
            All leads
          </button>
          {canCreate ? (
            <button
              type="button"
              className="w-full px-3 py-1.5 text-left text-[13px] hover:bg-surface-muted"
              onClick={() => {
                setOpen(false)
                onCreate()
              }}
            >
              Create lead
            </button>
          ) : null}
          <button
            type="button"
            className={`w-full px-3 py-1.5 text-left text-[13px] hover:bg-surface-muted ${
              value === 'quotation' ? 'font-semibold text-primary' : ''
            }`}
            onClick={() => pick('quotation')}
          >
            Inquiry
          </button>
        </div>
      ) : null}
    </div>
  )
}

const SOURCE_LABEL = Object.fromEntries(LEAD_SOURCES.map((s) => [s.value, s.label]))
const STATUS_LABEL = Object.fromEntries(LEAD_STATUSES.map((s) => [s.value, s.label]))

const MANUAL_STATUS_VALUES = new Set(['NEW', 'FOLLOW_UP', 'LOST', 'CANCELLED'])

function SummaryCard({ label, value, active, onClick, accent }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`card p-3 text-left transition-shadow hover:shadow-sm border ${
        active ? 'border-primary ring-1 ring-primary/20' : 'border-border'
      }`}
    >
      <p className="text-[11px] font-medium text-text-secondary uppercase tracking-wide">{label}</p>
      <p className={`text-[20px] font-bold tracking-tight mt-0.5 ${accent || 'text-text'}`}>{value}</p>
    </button>
  )
}

export default function LeadsList() {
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
    setFilters,
    clearFilters,
    hasActiveFilters,
  } = useListQuery({
    defaultLimit: 10,
    debounceMs: 50,
    filterKeys: [
      'view',
      'status',
      'leadSource',
      'tripType',
      'travelDateFrom',
      'travelDateTo',
      'mobile',
      'leadId',
      'paymentStatus',
    ],
  })

  const [rows, setRows] = useState([])
  const [tripTypes, setTripTypes] = useState([])
  const [stats, setStats] = useState(null)
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [listBusy, setListBusy] = useState(false)
  const loadAbortRef = useRef(null)
  const hasLoadedRef = useRef(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [convertTarget, setConvertTarget] = useState(null)
  const [customerType, setCustomerType] = useState('UNVERIFIED')
  const [converting, setConverting] = useState(false)
  const [statusTarget, setStatusTarget] = useState(null)
  const [statusForm, setStatusForm] = useState({ status: '', reason: '', notes: '' })
  const [statusSaving, setStatusSaving] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [assignTarget, setAssignTarget] = useState(null)
  const [detailsTarget, setDetailsTarget] = useState(null)
  const [assignBusy, setAssignBusy] = useState(false)
  const [fareOverConfirm, setFareOverConfirm] = useState(null)
  const fareOverActionRef = useRef(null)
  const [actionBusyCode, setActionBusyCode] = useState('')
  const [completeTarget, setCompleteTarget] = useState(null)
  const [exportBusy, setExportBusy] = useState('')
  const [fleetOptions, setFleetOptions] = useState({ vendors: [], drivers: [], vehicles: [] })
  const [assignForm, setAssignForm] = useState({
    vendor: '',
    driver: '',
    vehicle: '',
    availabilityFilter: 'FREE',
    driverFare: '',
    driverAdvancePaid: '',
    tollCharges: '',
    parkingCharges: '',
    otherCharges: '',
    otherChargeItems: [],
    notifyEmail: true,
    notifyWhatsApp: true,
    notifySms: true,
  })

  const canConvert = can('leads.convert') || can('customers.create')
  const canChangeStatus = can('leads.status') || can('leads.edit')
  const canCancelBooking = can('leads.bookings_cancel')
  const canAssign = can('leads.bookings_confirm') || can('leads.edit') || can('leads.view')
  const canCompleteTrip =
    can('leads.bookings_complete') || can('leads.bookings_confirm') || can('leads.edit')
  const canCreateInvoice = can('invoices.create') || can('leads.edit')
  const listView = filters.view || ''

  const buildFilterParams = useCallback(() => {
    const params = {}
    if (search) params.search = search
    if (listView === 'quotation') {
      const st = String(filters.status || '').toUpperCase()
      params.status = ['QUOTATION_SENT', 'QUOTATION_ACCEPTED'].includes(st)
        ? st
        : QUOTATION_STATUS_CSV
    } else if (listView === 'unassigned') {
      params.status = 'UNASSIGNED'
    } else if (listView === 'assigned') {
      const st = String(filters.status || '').toUpperCase()
      params.status = ['ASSIGNED', 'TRIP_STARTED'].includes(st) ? st : ASSIGNED_STATUS_CSV
    } else if (listView === 'completed') {
      params.status = 'COMPLETED'
    } else if (filters.status) {
      params.status = filters.status
    }
    if (filters.leadSource) params.leadSource = filters.leadSource
    if (filters.tripType) params.tripType = filters.tripType
    if (filters.travelDateFrom) params.travelDateFrom = filters.travelDateFrom
    if (filters.travelDateTo) params.travelDateTo = filters.travelDateTo
    if (filters.mobile) params.mobile = filters.mobile
    if (filters.leadId) params.leadId = filters.leadId
    if (filters.paymentStatus) params.paymentStatus = filters.paymentStatus
    return params
  }, [
    search,
    listView,
    filters.status,
    filters.leadSource,
    filters.tripType,
    filters.travelDateFrom,
    filters.travelDateTo,
    filters.mobile,
    filters.leadId,
    filters.paymentStatus,
  ])

  const handleExport = async (kind) => {
    if (!can('leads.view')) {
      addToast('No export permission', 'error')
      return
    }
    setExportBusy(kind)
    try {
      if (kind === 'excel') await exportLeadsExcel(buildFilterParams())
      else await exportLeadsPdf(buildFilterParams())
      addToast(kind === 'excel' ? 'Excel downloaded' : 'PDF downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExportBusy('')
    }
  }

  useEffect(() => {
    listTripTypes({ limit: 100, page: 1 })
      .then((json) => setTripTypes(Array.isArray(json.data) ? json.data : []))
      .catch(() => setTripTypes([]))
  }, [])

  const loadStats = useCallback(() => {
    getLeadStats()
      .then((json) => setStats(json.data || null))
      .catch(() => setStats(null))
  }, [])

  const load = useCallback(async () => {
    if (loadAbortRef.current) loadAbortRef.current.abort()
    const ac = new AbortController()
    loadAbortRef.current = ac
    if (!hasLoadedRef.current) setLoading(true)
    else setListBusy(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (listView === 'quotation') {
        const st = String(filters.status || '').toUpperCase()
        params.status = ['QUOTATION_SENT', 'QUOTATION_ACCEPTED'].includes(st)
          ? st
          : QUOTATION_STATUS_CSV
      } else if (listView === 'unassigned') {
        params.status = 'UNASSIGNED'
      } else if (listView === 'assigned') {
        const st = String(filters.status || '').toUpperCase()
        params.status = ['ASSIGNED', 'TRIP_STARTED'].includes(st) ? st : ASSIGNED_STATUS_CSV
      } else if (listView === 'completed') {
        params.status = 'COMPLETED'
      } else if (filters.status) {
        params.status = filters.status
      }
      if (filters.leadSource) params.leadSource = filters.leadSource
      if (filters.tripType) params.tripType = filters.tripType
      if (filters.travelDateFrom) params.travelDateFrom = filters.travelDateFrom
      if (filters.travelDateTo) params.travelDateTo = filters.travelDateTo
      if (filters.mobile) params.mobile = filters.mobile
      if (filters.leadId) params.leadId = filters.leadId
      if (filters.paymentStatus) params.paymentStatus = filters.paymentStatus

      const json = await listLeads(params, { signal: ac.signal })
      if (ac.signal.aborted) return
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      hasLoadedRef.current = true
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      if (err?.name === 'AbortError' || ac.signal.aborted) return
      addToast(err.message || 'Failed to load leads', 'error')
      setRows([])
    } finally {
      if (loadAbortRef.current === ac) {
        setLoading(false)
        setListBusy(false)
      }
    }
  }, [
    page,
    search,
    limit,
    listView,
    filters.status,
    filters.leadSource,
    filters.tripType,
    filters.travelDateFrom,
    filters.travelDateTo,
    filters.mobile,
    filters.leadId,
    filters.paymentStatus,
    setPage,
    addToast,
  ])

  useEffect(() => {
    load()
    return () => {
      if (loadAbortRef.current) loadAbortRef.current.abort()
    }
  }, [load])

  useEffect(() => {
    loadStats()
  }, [loadStats])

  const statusOptions = useMemo(() => {
    if (listView === 'assigned') {
      return [
        { value: 'All', label: 'All assigned' },
        { value: 'ASSIGNED', label: 'Assigned' },
        { value: 'TRIP_STARTED', label: 'Assigned (legacy)' },
      ]
    }
    if (listView === 'quotation') {
      return [
        { value: 'All', label: 'All quotation' },
        { value: 'QUOTATION_SENT', label: 'Quotation sent' },
        { value: 'QUOTATION_ACCEPTED', label: 'Quotation accepted' },
      ]
    }
    if (listView === 'unassigned') {
      return [{ value: 'UNASSIGNED', label: 'Unassigned' }]
    }
    if (listView === 'completed') {
      return [{ value: 'COMPLETED', label: 'Completed' }]
    }
    return [
      { value: 'All', label: 'All statuses' },
      ...LEAD_STATUSES.map((s) => ({ value: s.value, label: s.label })),
    ]
  }, [listView])

  const filteredFleetDrivers = useMemo(() => {
    const rows = fleetOptions.drivers || []
    let list = []
    if (!assignForm.vendor) list = []
    else if (assignForm.vendor === OTHER_VENDOR) list = rows.filter((d) => !d.vendor?.code)
    else list = rows.filter((d) => d.vendor?.code === assignForm.vendor)
    if (assignForm.availabilityFilter === 'BUSY') list = list.filter((d) => d.availability === 'BUSY')
    else if (assignForm.availabilityFilter === 'FREE') list = list.filter((d) => d.availability !== 'BUSY')
    return list
  }, [fleetOptions.drivers, assignForm.vendor, assignForm.availabilityFilter])

  const filteredFleetVehicles = useMemo(() => {
    const rows = fleetOptions.vehicles || []
    let list = []
    if (!assignForm.vendor) list = []
    else if (assignForm.vendor === OTHER_VENDOR) list = rows.filter((v) => !v.vendor?.code)
    else list = rows.filter((v) => v.vendor?.code === assignForm.vendor)
    if (assignForm.availabilityFilter === 'BUSY') list = list.filter((v) => v.availability === 'BUSY')
    else if (assignForm.availabilityFilter === 'FREE') list = list.filter((v) => v.availability !== 'BUSY')
    return list
  }, [fleetOptions.vehicles, assignForm.vendor, assignForm.availabilityFilter])

  const openAssignModal = async (row) => {
    setAssignTarget(row)
    setAssignForm({
      vendor: row.booking?.vendor?.code || (row.booking?.driver ? OTHER_VENDOR : ''),
      driver: row.booking?.driver?.code || '',
      vehicle: row.booking?.vehicle?.code || '',
      availabilityFilter: 'FREE',
      driverFare: moneyToInput(row.booking?.driverFare),
      driverAdvancePaid: moneyToInput(row.booking?.driverAdvancePaid),
      tollCharges: moneyToInput(row.tollCharges),
      parkingCharges: moneyToInput(row.parkingCharges),
      otherCharges: moneyToInput(row.otherCharges),
      otherChargeItems: hydrateOtherChargeItems(row.otherChargeItems, row.otherCharges),
      notifyEmail: true,
      notifyWhatsApp: true,
      notifySms: true,
    })
    try {
      const [v, d, veh] = await Promise.all([
        listVendors({ limit: 200, status: 'ACTIVE' }).catch(() => ({ data: [] })),
        listDrivers({ limit: 200, status: 'ACTIVE' }).catch(() => ({ data: [] })),
        listVehicles({ limit: 200, status: 'ACTIVE' }).catch(() => ({ data: [] })),
      ])
      setFleetOptions({
        vendors: v.data || v.rows || [],
        drivers: d.data || d.rows || [],
        vehicles: veh.data || veh.rows || [],
      })
    } catch {
      setFleetOptions({ vendors: [], drivers: [], vehicles: [] })
    }
  }

  const submitAssign = () => {
    if (!assignTarget) return
    if (!assignForm.vendor || !assignForm.driver || !assignForm.vehicle) {
      addToast('Vendor, driver and vehicle required', 'warning')
      return
    }
    const totalFare = resolveBookingTotalFare(assignTarget)
    const run = async () => {
      setAssignBusy(true)
      try {
        await assignFleet(assignTarget.code, {
          vendor: assignForm.vendor === OTHER_VENDOR ? 'other' : assignForm.vendor,
          driver: assignForm.driver,
          vehicle: assignForm.vehicle,
          ...driverFareBodyFromForm(assignForm),
          notifyEmail: assignForm.notifyEmail,
          notifyWhatsApp: assignForm.notifyWhatsApp,
          notifySms: assignForm.notifySms,
        })
        addToast('Fleet assigned', 'success')
        setAssignTarget(null)
        load()
        loadStats()
      } catch (err) {
        addToast(err.message || 'Assign failed', 'error')
      } finally {
        setAssignBusy(false)
      }
    }
    if (isDriverFareOverTotal(assignForm.driverFare, totalFare)) {
      fareOverActionRef.current = run
      setFareOverConfirm({
        message: driverFareOverConfirmMessage(assignForm.driverFare, totalFare),
        loss: driverFareDeficit(assignForm.driverFare, totalFare),
      })
      return
    }
    run()
  }

  const runCreateInvoice = async (row) => {
    setActionBusyCode(row.code)
    try {
      await createInvoice(row.code)
      addToast('Invoice created', 'success')
      load()
      loadStats()
    } catch (err) {
      addToast(err.message || 'Invoice failed', 'error')
    } finally {
      setActionBusyCode('')
    }
  }

  const runCompleteAndInvoice = async () => {
    const row = completeTarget
    if (!row?.code) return
    setActionBusyCode(row.code)
    setCompleteTarget(null)
    try {
      await completeTrip(row.code)
      try {
        await createInvoice(row.code)
        addToast('Trip completed · invoice generated', 'success')
      } catch (invErr) {
        addToast(
          invErr.message ||
            'Trip completed, but invoice failed. Create the invoice from the Completed list.',
          'warning'
        )
      }
      setDetailsTarget(null)
      load()
      loadStats()
    } catch (err) {
      addToast(err.message || 'Complete trip failed', 'error')
    } finally {
      setActionBusyCode('')
    }
  }

  const setListView = (next) => {
    if (next === 'All' || !next) {
      setFilters({ view: '', status: '' })
      return
    }
    if (next === 'quotation') {
      setFilters({ view: 'quotation', status: '' })
      return
    }
    if (next === 'unassigned') {
      setFilters({ view: 'unassigned', status: '' })
      return
    }
    if (next === 'assigned') {
      setFilters({ view: 'assigned', status: '' })
      return
    }
    if (next === 'completed') {
      setFilters({ view: 'completed', status: '' })
      return
    }
    setFilters({ view: 'assigned', status: '' })
  }
  const sourceOptions = [
    { value: 'All', label: 'All sources' },
    ...LEAD_SOURCES.map((s) => ({ value: s.value, label: s.label })),
  ]
  const tripTypeOptions = [
    { value: 'All', label: 'All trip types' },
    ...tripTypes.map((t) => ({ value: t._id, label: t.name })),
  ]
  const paymentStatusOptions = [
    { value: 'All', label: 'All payments' },
    { value: 'UNPAID', label: 'Unpaid' },
    { value: 'PARTIALLY_PAID', label: 'Partially paid' },
    { value: 'PAID', label: 'Paid' },
  ]

  const openStatusModal = (row, nextStatus) => {
    setStatusTarget(row)
    setStatusForm({ status: nextStatus, reason: '', notes: '' })
  }

  const submitStatusChange = async () => {
    if (!statusTarget) return
    const { status, reason, notes } = statusForm
    if (status === 'CANCELLED' && !canCancelBooking) {
      addToast('You do not have permission to cancel bookings', 'error')
      return
    }
    if ((status === 'LOST' || status === 'CANCELLED') && !reason.trim()) {
      addToast('Reason is required for this status', 'error')
      return
    }
    setStatusSaving(true)
    try {
      await changeLeadStatus(statusTarget.code, { status, reason: reason.trim(), notes: notes.trim() })
      addToast('Lead status updated', 'success')
      setStatusTarget(null)
      load()
      loadStats()
    } catch (err) {
      addToast(err.message || 'Status update failed', 'error')
    } finally {
      setStatusSaving(false)
    }
  }

  const statCards = stats
    ? [
        { key: 'total', label: 'Total', value: stats.total, filter: '' },
        { key: 'NEW', label: 'New', value: stats.NEW ?? 0, filter: 'NEW' },
        { key: 'FOLLOW_UP', label: 'Follow Up', value: stats.FOLLOW_UP ?? 0, filter: 'FOLLOW_UP' },
        {
          key: 'QUOTATION_SENT',
          label: 'Quotation Sent',
          value: stats.QUOTATION_SENT ?? 0,
          filter: 'QUOTATION_SENT',
        },
        {
          key: 'QUOTATION_ACCEPTED',
          label: 'Quotation Accepted',
          value: stats.QUOTATION_ACCEPTED ?? 0,
          filter: 'QUOTATION_ACCEPTED',
        },
        { key: 'UNASSIGNED', label: 'Unassigned', value: stats.UNASSIGNED ?? 0, filter: 'UNASSIGNED' },
        {
          key: 'ASSIGNED',
          label: 'Assigned',
          value: (stats.ASSIGNED ?? 0) + (stats.TRIP_STARTED ?? 0),
          filter: 'ASSIGNED',
        },
        { key: 'COMPLETED', label: 'Completed', value: stats.COMPLETED ?? 0, filter: 'COMPLETED' },
        { key: 'LOST', label: 'Lost', value: stats.LOST ?? 0, filter: 'LOST' },
        { key: 'CANCELLED', label: 'Cancelled', value: stats.CANCELLED ?? 0, filter: 'CANCELLED' },
        {
          key: 'todayFollowUps',
          label: "Today's Follow-ups",
          value: stats.todayFollowUps ?? 0,
          filter: null,
          accent: 'text-info',
        },
        {
          key: 'overdueFollowUps',
          label: 'Overdue',
          value: stats.overdueFollowUps ?? 0,
          filter: null,
          accent: 'text-danger',
        },
      ]
    : []

  return (
    <div>
      <PageHeader
        title="Leads"
        subtitle="Enquiries through quotation, booking, and payment — filter and act in one place."
        actions={
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                load()
                loadStats()
              }}
              title="Refresh"
            >
              <RefreshCw size={14} />
            </button>
            {can('leads.view') ? (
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
            ) : null}
            {can('leads.create') ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => navigate('/leads/new')}
                  title="Search an existing lead and create a new trip"
                >
                  <RotateCcw size={15} /> Repeat trip
                </button>
                <button type="button" className="btn btn-primary" onClick={() => navigate('/leads/new')}>
                  <Plus size={15} /> Add Lead
                </button>
              </>
            ) : null}
          </div>
        }
      />

      {stats ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-3 mb-5">
          {statCards.map((c) => (
            <SummaryCard
              key={c.key}
              label={c.label}
              value={c.value}
              accent={c.accent}
              active={
                c.filter != null &&
                (c.filter === 'UNASSIGNED'
                  ? listView === 'unassigned'
                  : c.filter === 'ASSIGNED' ||
                      c.filter === 'COMPLETED'
                    ? listView === 'assigned' &&
                      (filters.status === c.filter ||
                        (!filters.status && c.filter === 'ASSIGNED'))
                    : !listView && filters.status === c.filter)
              }
              onClick={() => {
                if (c.filter == null) return
                if (c.filter === 'UNASSIGNED') {
                  setListView(listView === 'unassigned' ? 'All' : 'unassigned')
                  return
                }
                if (c.filter === 'ASSIGNED') {
                  setFilters({
                    view: listView === 'assigned' && !filters.status ? '' : 'assigned',
                    status: '',
                  })
                  return
                }
                if (c.filter === 'COMPLETED') {
                  setFilters({
                    view: 'assigned',
                    status: listView === 'assigned' && filters.status === 'COMPLETED' ? '' : 'COMPLETED',
                  })
                  return
                }
                setFilters({
                  view: '',
                  status: filters.status === c.filter && !listView ? '' : c.filter,
                })
              }}
            />
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-col sm:flex-row gap-3 flex-wrap items-stretch sm:items-center">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder={listBusy ? 'Searching…' : 'Search ID, name, phone, email, locations…'}
            className="flex-1 max-w-sm"
          />
          <ListViewMenu
            value={listView || 'All'}
            canCreate={can('leads.create')}
            onChange={setListView}
            onCreate={() => navigate('/leads/new')}
          />
          <button
            type="button"
            className={`btn btn-secondary inline-flex items-center gap-1.5 ${
              filtersOpen || hasActiveFilters ? 'ring-1 ring-primary/30 text-primary' : ''
            }`}
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
          >
            <Filter size={14} />
            Filters
            {hasActiveFilters ? (
              <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-white">
                !
              </span>
            ) : null}
            <ChevronDown
              size={14}
              className={`transition-transform ${filtersOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              Clear All
            </button>
          )}
        </div>

        {listView === 'quotation' ? (
          <p className="text-[12px] text-text-secondary">
            Leads with quotation sent or accepted — create booking from here.
          </p>
        ) : null}
        {listView === 'unassigned' ? (
          <p className="text-[12px] text-text-secondary">
            Confirmed bookings waiting for fleet — Assign directly from here.
          </p>
        ) : null}
        {listView === 'assigned' ? (
          <p className="text-[12px] text-text-secondary">
            Fleet assigned / in trip — start trip or complete from here.
          </p>
        ) : null}
        {listView === 'completed' ? (
          <p className="text-[12px] text-text-secondary">
            Completed trips — fleet, payment, and invoice from here.
          </p>
        ) : null}

        {filtersOpen ? (
          <div className="card p-4 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
              <FilterDropdown
                value={
                  listView === 'unassigned'
                    ? 'UNASSIGNED'
                    : listView === 'completed'
                      ? 'COMPLETED'
                      : filters.status || 'All'
                }
                onChange={(v) => setFilter('status', v === 'All' ? '' : v)}
                options={statusOptions}
                disabled={listView === 'unassigned' || listView === 'completed'}
              />
              <FilterDropdown
                value={filters.leadSource || 'All'}
                onChange={(v) => setFilter('leadSource', v === 'All' ? '' : v)}
                options={sourceOptions}
              />
              <FilterDropdown
                value={filters.tripType || 'All'}
                onChange={(v) => setFilter('tripType', v === 'All' ? '' : v)}
                options={tripTypeOptions}
              />
              <FilterDropdown
                value={filters.paymentStatus || 'All'}
                onChange={(v) => setFilter('paymentStatus', v === 'All' ? '' : v)}
                options={paymentStatusOptions}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
              <FormField label="Lead ID">
                <input
                  type="text"
                  className="form-input"
                  placeholder="LD-…"
                  value={filters.leadId || ''}
                  onChange={(e) => setFilter('leadId', e.target.value)}
                />
              </FormField>
              <FormField label="Mobile">
                <input
                  type="text"
                  className="form-input"
                  placeholder="10-digit"
                  value={filters.mobile || ''}
                  onChange={(e) => setFilter('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
                />
              </FormField>
              <FormField label="Travel from">
                <input
                  type="date"
                  className="form-input"
                  value={filters.travelDateFrom || ''}
                  onChange={(e) => setFilter('travelDateFrom', e.target.value)}
                />
              </FormField>
              <FormField label="Travel to">
                <input
                  type="date"
                  className="form-input"
                  value={filters.travelDateTo || ''}
                  onChange={(e) => setFilter('travelDateTo', e.target.value)}
                />
              </FormField>
            </div>
          </div>
        ) : null}
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No leads"
            description="Create a lead or adjust filters."
            action={
              can('leads.create') ? (
                <button type="button" className="btn btn-primary" onClick={() => navigate('/leads/new')}>
                  <Plus size={15} /> Add Lead
                </button>
              ) : null
            }
          />
        ) : (
          <div className={`overflow-hidden ${listBusy ? 'opacity-60 pointer-events-none' : ''}`}>
            <table className="w-full text-left table-fixed">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[10px] uppercase tracking-wide text-text-secondary">
                  <th className="pl-3 pr-1 py-2 font-medium w-8">#</th>
                  <th className="px-1.5 py-2 font-medium w-[9%]">Lead ID</th>
                  <th className="px-1.5 py-2 font-medium w-[13%]">Customer</th>
                  <th className="px-1.5 py-2 font-medium w-[8%]">Type</th>
                  <th className="px-1.5 py-2 font-medium w-[9%]">Mobile</th>
                  <th className="px-1.5 py-2 font-medium w-[11%]">Travel</th>
                  <th className="px-1.5 py-2 font-medium w-[10%]">Pickup</th>
                  <th className="px-1.5 py-2 font-medium w-[10%]">Drop</th>
                  <th className="px-1.5 py-2 font-medium w-[8%]">Zone</th>
                  <th className="px-1.5 py-2 font-medium w-[9%]">Status</th>
                  {listView === 'assigned' || listView === 'completed' ? (
                    <th className="px-1.5 py-2 font-medium w-[10%]">Fleet</th>
                  ) : listView === 'unassigned' ? (
                    <th className="px-1.5 py-2 font-medium w-[9%]">Booking</th>
                  ) : null}
                  <th className="px-1.5 py-2 font-medium w-[7%]">
                    {listView === 'unassigned' ||
                    listView === 'assigned' ||
                    listView === 'completed'
                      ? 'Amt'
                      : 'Fare'}
                  </th>
                  <th className="px-1.5 py-2 font-medium w-[7%]">Pay</th>
                  <th className="px-1 py-2 font-medium w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, index) => {
                  const becameCustomer = Boolean(r.convertedCustomer?.code || r.becameCustomer)
                  const customerTypeValue = String(
                    r.convertedCustomer?.customerType || ''
                  ).toUpperCase()
                  const isB2bOrVerified =
                    customerTypeValue === 'B2B' || customerTypeValue === 'VERIFIED'
                  // Make customer for Normal / not-yet Verified|B2B (even if already linked as Normal)
                  const showMakeCustomer =
                    canConvert &&
                    !isB2bOrVerified &&
                    listView !== 'unassigned' &&
                    listView !== 'assigned' &&
                    listView !== 'completed'
                  const typeLabel = customerTypeValue
                    ? customerTypeLabel(customerTypeValue)
                    : 'Normal'
                  const srNo = (page - 1) * (pagination.limit || limit) + index + 1
                  const statusMenuItems = LEAD_STATUSES.filter((s) => {
                    if (!MANUAL_STATUS_VALUES.has(s.value)) return false
                    if (s.value === r.status) return false
                    if (
                      s.value === 'UNASSIGNED' ||
                      s.value === 'ASSIGNED' ||
                      s.value === 'TRIP_STARTED' ||
                      s.value === 'COMPLETED' ||
                      s.value === 'QUOTATION_SENT' ||
                      s.value === 'QUOTATION_ACCEPTED'
                    ) {
                      return false
                    }
                    // Cancel is a separate privileged permission — not covered by leads.status
                    if (s.value === 'CANCELLED') return canCancelBooking
                    return canChangeStatus
                  }).map((s) => ({
                    key: `st-${s.value}`,
                    label: `Mark ${s.label}`,
                    onClick: () => openStatusModal(r, s.value),
                  }))

                  return (
                    <tr key={r.code} className="border-b border-border last:border-0 hover:bg-surface-muted/50">
                      <td className="pl-3 pr-2 py-2 text-[11px] text-text-secondary tabular-nums">{srNo}</td>
                      <td className="px-2 py-2 text-[11px] font-semibold tracking-wide text-primary truncate">
                        <Link to={`/leads/${r.code}`} title={r.uniqueId || ''}>
                          {r.uniqueId || '—'}
                        </Link>
                      </td>
                      <td className="px-2 py-2 min-w-0">
                        <Link
                          to={`/leads/${r.code}`}
                          className="font-medium text-[12px] text-primary block truncate"
                          title={r.name}
                        >
                          {r.name}
                        </Link>
                        {r.email ? (
                          <p className="text-[10px] text-text-secondary truncate" title={r.email}>
                            {r.email}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2">
                        {becameCustomer && r.convertedCustomer?.code ? (
                          <CustomerTypeBadge
                            type={customerTypeValue || 'UNVERIFIED'}
                            label={typeLabel}
                            to={`/customers/${r.convertedCustomer.code}`}
                            size="xs"
                          />
                        ) : (
                          <CustomerTypeBadge type="UNVERIFIED" size="xs" />
                        )}
                      </td>
                      <td className="px-2 py-2 text-[11px] font-medium whitespace-nowrap">{r.phone}</td>
                      <td className="px-2 py-2 text-[11px] whitespace-nowrap">
                        <p title={formatTravelRange(r.travelDate, r.travelEndDate)}>
                          {formatTravelRange(r.travelDate, r.travelEndDate)}
                        </p>
                        {r.travelTime ? (
                          <p className="text-[10px] text-text-secondary">{r.travelTime}</p>
                        ) : null}
                      </td>
                      <td
                        className="px-1.5 py-2 text-[11px] truncate"
                        title={r.pickupLocation || ''}
                      >
                        {r.pickupLocation || '—'}
                      </td>
                      <td
                        className="px-1.5 py-2 text-[11px] truncate"
                        title={r.dropLocation || ''}
                      >
                        {r.dropLocation || '—'}
                      </td>
                      <td className="px-1.5 py-2 text-[11px] truncate" title={r.zone?.name || ''}>
                        {r.zone?.name ? (
                          <span className="inline-flex items-center gap-1 min-w-0 max-w-full">
                            <span
                              className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: r.zone.color || '#2563EB' }}
                            />
                            <span className="truncate">{r.zone.name}</span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-2 py-2 overflow-hidden align-middle">
                        <StatusBadge
                          status={r.status}
                          className="!max-w-full !px-1.5 !text-[10px]"
                        />
                      </td>
                      {listView === 'assigned' || listView === 'completed' ? (
                        <td className="px-1.5 py-2 text-[11px] min-w-0">
                          <p className="truncate" title={r.booking?.driver?.name || ''}>
                            {r.booking?.driver?.name || '—'}
                          </p>
                          <p
                            className="text-[10px] font-medium text-text-secondary truncate"
                            title={r.booking?.vehicle?.vehicleNumber || ''}
                          >
                            {r.booking?.vehicle?.vehicleNumber || '—'}
                          </p>
                        </td>
                      ) : listView === 'unassigned' ? (
                        <td className="px-1.5 py-2 text-[11px] font-medium text-primary truncate">
                          {r.booking?.uniqueId || r.booking?.code || '—'}
                        </td>
                      ) : null}
                      <td className="px-2 py-2 text-[11px] font-medium whitespace-nowrap overflow-hidden">
                        {listView === 'unassigned' ||
                        listView === 'assigned' ||
                        listView === 'completed'
                          ? completeFareFromRow(r) != null
                            ? formatCurrency(completeFareFromRow(r))
                            : '—'
                          : r.tripPrice != null && r.tripPrice !== ''
                            ? formatCurrency(r.tripPrice)
                            : r.quotationAmount != null
                              ? formatCurrency(r.quotationAmount)
                              : '—'}
                      </td>
                      <td className="px-2 py-2 overflow-hidden align-middle">
                        {r.paymentStatus ? (
                          <StatusBadge
                            status={r.paymentStatus}
                            className="!max-w-full !px-1.5 !text-[10px]"
                          />
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-1 py-2">
                        <div className="flex items-center gap-1 justify-end">
                          {listView === 'unassigned' ||
                          listView === 'assigned' ||
                          listView === 'completed' ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm px-2"
                              title="Details"
                              onClick={() => setDetailsTarget(r)}
                            >
                              <Eye size={13} />
                            </button>
                          ) : null}
                          {listView === 'unassigned' && canAssign ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => openAssignModal(r)}
                            >
                              Assign
                            </button>
                          ) : null}
                          {listView === 'completed' && canCreateInvoice ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={actionBusyCode === r.code}
                              onClick={() => runCreateInvoice(r)}
                            >
                              <FileText size={13} /> Invoice
                            </button>
                          ) : null}
                          <ActionMenu
                            items={[
                              {
                                key: 'details',
                                label: 'Details',
                                icon: Eye,
                                hidden:
                                  listView !== 'unassigned' &&
                                  listView !== 'assigned' &&
                                  listView !== 'completed',
                                onClick: () => setDetailsTarget(r),
                              },
                              {
                                key: 'assign',
                                label: listView === 'assigned' ? 'Change fleet' : 'Assign fleet',
                                icon: UserPlus,
                                tone: 'primary',
                                hidden:
                                  listView === 'completed' ||
                                  !canAssign ||
                                  !['UNASSIGNED', 'ASSIGNED', 'TRIP_STARTED'].includes(r.status),
                                onClick: () => openAssignModal(r),
                              },
                              {
                                key: 'booking',
                                label: 'Open booking',
                                icon: FileText,
                                tone: 'primary',
                                hidden: !['UNASSIGNED', 'ASSIGNED', 'TRIP_STARTED', 'COMPLETED'].includes(r.status),
                                onClick: () => navigate(`/leads/${r.code}?tab=booking`),
                              },
                              ...statusMenuItems,
                              {
                                key: 'view',
                                label: 'View lead',
                                icon: Eye,
                                onClick: () => navigate(`/leads/${r.code}`),
                              },
                              {
                                key: 'followup',
                                label: 'Follow-up',
                                icon: CalendarClock,
                                tone: 'primary',
                                hidden:
                                  listView === 'unassigned' ||
                                  listView === 'assigned' ||
                                  listView === 'completed',
                                onClick: () => navigate(`/leads/${r.code}?tab=followups`),
                              },
                              {
                                key: 'edit',
                                label: 'Edit',
                                icon: Pencil,
                                tone: 'primary',
                                hidden: !can('leads.edit'),
                                onClick: () => navigate(`/leads/${r.code}/edit`),
                              },
                              {
                                key: 'repeat',
                                label: 'Repeat trip',
                                icon: RotateCcw,
                                tone: 'primary',
                                hidden: !can('leads.create'),
                                onClick: () =>
                                  navigate(`/leads/new?repeatFrom=${encodeURIComponent(r.code)}`),
                              },
                              {
                                key: 'convert',
                                label: 'Make customer',
                                icon: UserPlus,
                                tone: 'primary',
                                // Normal / unlinked — pick Verified or B2B (or keep Normal)
                                hidden: !showMakeCustomer,
                                onClick: () => {
                                  setCustomerType('UNVERIFIED')
                                  setConvertTarget(r)
                                },
                              },
                              {
                                key: 'delete',
                                label: 'Delete',
                                icon: Trash2,
                                tone: 'danger',
                                hidden: !can('leads.delete'),
                                onClick: () => setDeleteTarget(r),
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

      <Modal
        open={Boolean(statusTarget)}
        onClose={() => !statusSaving && setStatusTarget(null)}
        title={
          statusForm.status === 'CANCELLED'
            ? 'Cancel booking?'
            : `Change status to ${STATUS_LABEL[statusForm.status] || statusForm.status}`
        }
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={statusSaving}
              onClick={() => setStatusTarget(null)}
            >
              Back
            </button>
            <button
              type="button"
              className={`btn ${statusForm.status === 'CANCELLED' || statusForm.status === 'LOST' ? 'btn-danger' : 'btn-primary'}`}
              disabled={statusSaving || ((statusForm.status === 'LOST' || statusForm.status === 'CANCELLED') && !statusForm.reason.trim())}
              onClick={submitStatusChange}
            >
              {statusSaving
                ? 'Saving…'
                : statusForm.status === 'CANCELLED'
                  ? 'Cancel booking'
                  : 'Update status'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-text-secondary">
            Lead <span className="font-medium text-text">{statusTarget?.uniqueId || statusTarget?.name}</span>
          </p>
          {(statusForm.status === 'LOST' || statusForm.status === 'CANCELLED') && (
            <>
              <FormField label="Reason" required>
                <input
                  className="form-input"
                  value={statusForm.reason}
                  onChange={(e) => setStatusForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Why was this lead closed?"
                />
              </FormField>
              <FormField label="Notes (optional)">
                <textarea
                  className="form-input min-h-[72px]"
                  value={statusForm.notes}
                  onChange={(e) => setStatusForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </FormField>
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(convertTarget)}
        onClose={() => !converting && setConvertTarget(null)}
        title="Convert to Customer"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={converting}
              onClick={() => setConvertTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={converting || !convertTarget}
              onClick={async () => {
                if (!convertTarget) return
                setConverting(true)
                try {
                  const json = await convertLead(convertTarget.code, { customerType })
                  addToast(
                    json?.upgraded
                      ? json.message || 'Customer type updated'
                      : json?.alreadyLinked
                        ? json.message || 'Already linked to customer'
                        : 'Lead converted to customer',
                    json?.alreadyLinked && !json?.upgraded ? 'warning' : 'success'
                  )
                  setConvertTarget(null)
                  load()
                } catch (err) {
                  if (err?.data?.data?.code) {
                    addToast(err.message || 'Already converted', 'warning')
                    setConvertTarget(null)
                    load()
                    return
                  }
                  addToast(err.message || 'Convert failed', 'error')
                } finally {
                  setConverting(false)
                }
              }}
            >
              {converting ? 'Converting…' : 'Convert'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-text-secondary">
            Create or upgrade customer for{' '}
            <span className="font-medium text-text">{convertTarget?.name}</span>
            {convertTarget?.phone ? ` (${convertTarget.phone})` : ''}. Normal can be upgraded to
            Verified or B2B.
          </p>
          <FormField label="Customer type" required>
            <select
              className="form-input"
              value={customerType}
              onChange={(e) => setCustomerType(e.target.value)}
              disabled={converting}
            >
              {CUSTOMER_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      </Modal>

      <BookingRowDetailsModal
        open={Boolean(detailsTarget)}
        row={detailsTarget}
        onClose={() => {
          if (completeTarget) return
          setDetailsTarget(null)
        }}
        canAssign={canAssign}
        canComplete={canCompleteTrip}
        onAssign={(row) => {
          setDetailsTarget(null)
          openAssignModal(row)
        }}
        onComplete={(row) => setCompleteTarget(row)}
        onSaved={() => load()}
      />

      <Modal
        open={Boolean(assignTarget)}
        onClose={() => !assignBusy && setAssignTarget(null)}
        title={`Assign fleet — ${assignTarget?.uniqueId || assignTarget?.name || ''}`}
        size="lg"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={assignBusy}
              onClick={() => setAssignTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                assignBusy ||
                !assignForm.vendor ||
                !assignForm.driver ||
                !assignForm.vehicle
              }
              onClick={submitAssign}
            >
              {assignBusy ? 'Saving…' : 'Assign & notify'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[12px] text-text-secondary">
            {assignTarget?.name}
            {assignTarget?.phone ? ` · ${assignTarget.phone}` : ''}
            {assignTarget?.travelDate
              ? ` · ${formatTravelRange(assignTarget.travelDate, assignTarget.travelEndDate)}`
              : ''}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Vendor" required>
              <select
                className="form-input"
                value={assignForm.vendor}
                onChange={(e) =>
                  setAssignForm((f) => ({
                    ...f,
                    vendor: e.target.value,
                    driver: '',
                    vehicle: '',
                  }))
                }
              >
                <option value="">Select vendor</option>
                <option value={OTHER_VENDOR}>Other</option>
                {fleetOptions.vendors.map((v) => (
                  <option key={v.code || v.id} value={v.code || v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Availability">
              <select
                className="form-input"
                value={assignForm.availabilityFilter}
                onChange={(e) =>
                  setAssignForm((f) => ({
                    ...f,
                    availabilityFilter: e.target.value,
                    driver: '',
                    vehicle: '',
                  }))
                }
              >
                <option value="All">All</option>
                <option value="FREE">Free only</option>
                <option value="BUSY">Busy only</option>
              </select>
            </FormField>
            <FormField label="Driver" required>
              <select
                className="form-input"
                value={assignForm.driver}
                disabled={!assignForm.vendor}
                onChange={(e) => setAssignForm((f) => ({ ...f, driver: e.target.value }))}
              >
                <option value="">Select driver</option>
                {filteredFleetDrivers.map((d) => (
                  <option key={d.code || d.id} value={d.code || d.id}>
                    {d.name}
                    {d.phone ? ` · ${d.phone}` : ''}
                    {d.availability === 'BUSY' ? ' · Busy' : ''}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Vehicle" required>
              <select
                className="form-input"
                value={assignForm.vehicle}
                disabled={!assignForm.vendor}
                onChange={(e) => setAssignForm((f) => ({ ...f, vehicle: e.target.value }))}
              >
                <option value="">Select vehicle</option>
                {filteredFleetVehicles.map((veh) => (
                  <option key={veh.code || veh.id} value={veh.code || veh.id}>
                    {veh.vehicleNumber}
                    {veh.availability === 'BUSY' ? ' · Busy' : ''}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <DriverFareFields
            tripPrice={assignTarget?.acceptedQuotation?.baseFare ?? assignTarget?.tripPrice}
            gstPercent={assignTarget?.acceptedQuotation?.gstPercent ?? assignTarget?.gstPercent}
            discount={assignTarget?.acceptedQuotation?.discount ?? 0}
            totalFare={resolveBookingTotalFare(assignTarget)}
            driverFare={assignForm.driverFare}
            driverAdvancePaid={assignForm.driverAdvancePaid}
            tollCharges={assignForm.tollCharges}
            parkingCharges={assignForm.parkingCharges}
            otherCharges={assignForm.otherCharges}
            otherChargeItems={assignForm.otherChargeItems}
            disabled={assignBusy}
            onChange={(patch) => setAssignForm((f) => ({ ...f, ...patch }))}
          />
          <div className="flex flex-wrap gap-3 text-[12px]">
            {[
              ['notifyEmail', 'Email'],
              ['notifyWhatsApp', 'WhatsApp'],
              ['notifySms', 'SMS'],
            ].map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={Boolean(assignForm[key])}
                  onChange={(e) =>
                    setAssignForm((f) => ({ ...f, [key]: e.target.checked }))
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      </Modal>

      <ConfirmationDialog
        open={Boolean(fareOverConfirm)}
        title="Driver fare above total"
        message={
          fareOverConfirm?.message ||
          'Driver fare is higher than total fare. Margin will go negative. Continue?'
        }
        confirmLabel={
          fareOverConfirm?.loss != null
            ? `Confirm (−${formatCurrency(fareOverConfirm.loss)})`
            : 'Continue'
        }
        danger
        onConfirm={() => {
          const fn = fareOverActionRef.current
          fareOverActionRef.current = null
          setFareOverConfirm(null)
          if (typeof fn === 'function') fn()
        }}
        onClose={() => {
          fareOverActionRef.current = null
          setFareOverConfirm(null)
        }}
      />

      <ConfirmationDialog
        open={Boolean(completeTarget)}
        title="Complete trip?"
        message={
          completeTarget
            ? `${completeTarget.uniqueId || completeTarget.name}: the trip will be marked complete, moved to Completed, and an invoice will be generated.`
            : ''
        }
        confirmLabel="Complete & invoice"
        onConfirm={runCompleteAndInvoice}
        onClose={() => setCompleteTarget(null)}
      />

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        title="Delete lead?"
        message={deleteTarget ? `Remove lead for ${deleteTarget.name}?` : ''}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteLead(deleteTarget.code)
            addToast('Lead deleted', 'success')
            setDeleteTarget(null)
            load()
            loadStats()
          } catch (err) {
            addToast(err.message || 'Delete failed', 'error')
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}