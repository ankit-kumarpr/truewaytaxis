import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, FileText, RefreshCw, UserPlus } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusBadge from '../../components/ui/StatusBadge'
import ActionMenu from '../../components/ui/ActionMenu'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import BookingRowDetailsModal from '../../components/ui/BookingRowDetailsModal'
import DriverFareFields, {
  driverFareBodyFromForm,
  driverFareDeficit,
  driverFareOverConfirmMessage,
  isDriverFareOverTotal,
  completeFareFromRow,
  driverSettlementTotalFromRow,
  moneyToInput,
  resolveBookingTotalFare,
} from '../../components/ui/DriverFareFields'
import { hydrateOtherChargeItems } from '../../utils/otherCharges'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listLeads,
  assignFleet,
  completeTrip,
  createInvoice,
} from '../../api/leads'
import { listVendors } from '../../api/vendors'
import { listDrivers } from '../../api/drivers'
import { listVehicles } from '../../api/vehicles'
import CustomerTypeBadge, { customerTypeLabel } from '../../components/ui/CustomerTypeBadge'
import { formatCurrency, formatDate, formatTravelRange } from '../../utils/format'

const ASSIGNED_STATUS_CSV = 'ASSIGNED,TRIP_STARTED'
const OTHER_VENDOR = '__other__'

const ASSIGNED_STATUS_OPTIONS = [
  { value: 'All', label: 'All assigned' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'TRIP_STARTED', label: 'Assigned (legacy)' },
]

/**
 * Dedicated booking tables (separate from All Leads).
 * @param {'unassigned' | 'assigned' | 'completed'} mode
 */
export default function BookingJobsList({ mode }) {
  const isUnassigned = mode === 'unassigned'
  const isCompleted = mode === 'completed'
  const isAssigned = mode === 'assigned'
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
    filterKeys: isAssigned
      ? ['status', 'travelDateFrom', 'travelDateTo']
      : ['travelDateFrom', 'travelDateTo'],
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [assignTarget, setAssignTarget] = useState(null)
  const [detailsTarget, setDetailsTarget] = useState(null)
  const [assignBusy, setAssignBusy] = useState(false)
  const [fareOverConfirm, setFareOverConfirm] = useState(null)
  const fareOverActionRef = useRef(null)
  const [actionBusyCode, setActionBusyCode] = useState('')
  const [completeTarget, setCompleteTarget] = useState(null)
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

  const canAssign = can('leads.bookings_confirm') || can('leads.edit') || can('leads.view')
  const canCompleteTrip =
    can('leads.bookings_complete') || can('leads.bookings_confirm') || can('leads.edit')
  const canCreateInvoice = can('invoices.create') || can('leads.edit')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (isUnassigned) {
        params.status = 'UNASSIGNED'
      } else if (isCompleted) {
        params.status = 'COMPLETED'
      } else {
        const st = String(filters.status || '').toUpperCase()
        params.status = ['ASSIGNED', 'TRIP_STARTED'].includes(st) ? st : ASSIGNED_STATUS_CSV
      }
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
      addToast(err.message || 'Failed to load bookings', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [
    page,
    search,
    limit,
    isUnassigned,
    isCompleted,
    filters.status,
    filters.travelDateFrom,
    filters.travelDateTo,
    setPage,
    addToast,
  ])

  useEffect(() => {
    load()
  }, [load])

  const filteredFleetDrivers = useMemo(() => {
    const list0 = fleetOptions.drivers || []
    let list = []
    if (!assignForm.vendor) list = []
    else if (assignForm.vendor === OTHER_VENDOR) list = list0.filter((d) => !d.vendor?.code)
    else list = list0.filter((d) => d.vendor?.code === assignForm.vendor)
    if (assignForm.availabilityFilter === 'BUSY') list = list.filter((d) => d.availability === 'BUSY')
    else if (assignForm.availabilityFilter === 'FREE')
      list = list.filter((d) => d.availability !== 'BUSY')
    return list
  }, [fleetOptions.drivers, assignForm.vendor, assignForm.availabilityFilter])

  const filteredFleetVehicles = useMemo(() => {
    const list0 = fleetOptions.vehicles || []
    let list = []
    if (!assignForm.vendor) list = []
    else if (assignForm.vendor === OTHER_VENDOR) list = list0.filter((v) => !v.vendor?.code)
    else list = list0.filter((v) => v.vendor?.code === assignForm.vendor)
    if (assignForm.availabilityFilter === 'BUSY') list = list.filter((v) => v.availability === 'BUSY')
    else if (assignForm.availabilityFilter === 'FREE')
      list = list.filter((v) => v.availability !== 'BUSY')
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
    } catch (err) {
      addToast(err.message || 'Complete trip failed', 'error')
    } finally {
      setActionBusyCode('')
    }
  }

  return (
    <div>
      <PageHeader
        title={
          isUnassigned
            ? 'Unassigned bookings'
            : isCompleted
              ? 'Completed bookings'
              : 'Assigned bookings'
        }
        subtitle={
          isUnassigned
            ? 'Confirmed bookings waiting for vendor / driver / vehicle.'
            : isCompleted
              ? 'Trips completed — review fleet, payment, and create invoices.'
              : 'Fleet assigned — start trip or continue to complete.'
        }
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
          placeholder="Search ID, name, phone, locations…"
          className="flex-1 min-w-[200px] max-w-sm"
        />
        {isAssigned ? (
          <FilterDropdown
            label="Status"
            value={filters.status || 'All'}
            onChange={(v) => setFilter('status', v === 'All' ? '' : v)}
            options={ASSIGNED_STATUS_OPTIONS}
            className="w-[170px]"
          />
        ) : null}
        <FormField label="Travel from" className="!mb-0 w-[150px]">
          <input
            type="date"
            className="form-input !py-1.5 text-[12px]"
            value={filters.travelDateFrom || ''}
            onChange={(e) => setFilter('travelDateFrom', e.target.value)}
          />
        </FormField>
        <FormField label="Travel to" className="!mb-0 w-[150px]">
          <input
            type="date"
            className="form-input !py-1.5 text-[12px]"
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
            title={
              isUnassigned
                ? 'No unassigned bookings'
                : isCompleted
                  ? 'No completed bookings'
                  : 'No assigned bookings'
            }
            description={
              isUnassigned
                ? 'When a booking is confirmed without fleet, it shows up here.'
                : isCompleted
                  ? 'Completed trips appear here with fleet and payment details.'
                  : 'Assigned / trip-started bookings appear here.'
            }
          />
        ) : (
          <div className="overflow-hidden">
            <table className="w-full text-left table-fixed">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[10px] uppercase tracking-wide text-text-secondary">
                  <th className="pl-3 pr-1 py-2 font-medium w-9">#</th>
                  <th className="px-2 py-2 font-medium w-[11%]">Lead</th>
                  <th className="px-2 py-2 font-medium w-[15%]">Customer</th>
                  <th className="px-2 py-2 font-medium w-[12%]">Travel</th>
                  <th className="px-2 py-2 font-medium w-[14%]">Route</th>
                  <th className="px-2 py-2 font-medium w-[10%]">Status</th>
                  {isUnassigned ? null : (
                    <th className="px-2 py-2 font-medium w-[13%]">Fleet</th>
                  )}
                  {isCompleted ? (
                    <th className="px-2 py-2 font-medium w-[9%]">Drv fare</th>
                  ) : null}
                  <th className="px-2 py-2 font-medium w-[8%]">Amt</th>
                  <th className="px-2 py-2 font-medium w-[8%]">Pay</th>
                  <th className="px-1 py-2 font-medium w-[12%]" />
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
                          to={`/leads/${r.code}?tab=booking`}
                          className="text-[11px] font-semibold text-primary block truncate"
                          title={r.uniqueId || ''}
                        >
                          {r.uniqueId || '—'}
                        </Link>
                        {r.booking?.uniqueId ? (
                          <p className="text-[10px] text-text-secondary truncate" title={r.booking.uniqueId}>
                            {r.booking.uniqueId}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 min-w-0">
                        <p className="text-[12px] font-medium truncate" title={r.name}>
                          {r.name}
                        </p>
                        <p className="text-[10px] text-text-secondary truncate">{r.phone || '—'}</p>
                        {becameCustomer && r.convertedCustomer?.code ? (
                          <CustomerTypeBadge
                            type={customerTypeValue || 'UNVERIFIED'}
                            label={typeLabel}
                            to={`/customers/${r.convertedCustomer.code}`}
                            size="sm"
                            className="mt-0.5"
                          />
                        ) : (
                          <CustomerTypeBadge type="UNVERIFIED" size="sm" className="mt-0.5" />
                        )}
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
                      <td className="px-2 py-2 overflow-hidden align-middle">
                        <StatusBadge status={r.status} className="!max-w-full !px-1.5 !text-[10px]" />
                      </td>
                      {isUnassigned ? null : (
                        <td className="px-2 py-2 text-[11px] min-w-0">
                          <p className="truncate" title={r.booking?.driver?.name || ''}>
                            {r.booking?.driver?.name || '—'}
                          </p>
                          <p
                            className="text-[10px] font-medium text-text-secondary truncate"
                            title={r.booking?.vehicle?.vehicleNumber || ''}
                          >
                            {r.booking?.vehicle?.vehicleNumber || '—'}
                          </p>
                          {isCompleted && r.booking?.vendor?.name ? (
                            <p className="text-[10px] text-text-secondary truncate">
                              {r.booking.vendor.name}
                            </p>
                          ) : null}
                        </td>
                      )}
                      {isCompleted ? (
                        <td className="px-2 py-2 text-[11px] min-w-0">
                          {r.booking?.driverFare != null ||
                          Number(r.tollCharges) > 0 ||
                          Number(r.parkingCharges) > 0 ||
                          Number(r.otherCharges) > 0 ? (
                            <>
                              <p className="font-medium truncate">
                                {formatCurrency(driverSettlementTotalFromRow(r))}
                              </p>
                              <p className="text-[10px] text-text-secondary truncate">
                                Adv {formatCurrency(r.booking.driverAdvancePaid ?? 0)}
                              </p>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      ) : null}
                      <td className="px-2 py-2 text-[11px] font-medium whitespace-nowrap overflow-hidden">
                        {formatCurrency(
                          completeFareFromRow(r) ?? r.booking?.totalAmount ?? r.quotationAmount ?? 0
                        )}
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
                        <div className="flex items-center gap-1 justify-end flex-wrap">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm px-2"
                            title="Details"
                            onClick={() => setDetailsTarget(r)}
                          >
                            <Eye size={13} />
                          </button>
                          {isUnassigned && canAssign ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => openAssignModal(r)}
                            >
                              Assign
                            </button>
                          ) : null}
                          {isCompleted && canCreateInvoice ? (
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
                                onClick: () => setDetailsTarget(r),
                              },
                              {
                                key: 'invoice',
                                label: 'Create invoice',
                                icon: FileText,
                                tone: 'primary',
                                hidden: !isCompleted || !canCreateInvoice,
                                onClick: () => runCreateInvoice(r),
                              },
                              {
                                key: 'assign',
                                label: isUnassigned ? 'Assign fleet' : 'Change fleet',
                                icon: UserPlus,
                                tone: 'primary',
                                hidden:
                                  isCompleted ||
                                  !canAssign ||
                                  !['UNASSIGNED', 'ASSIGNED', 'TRIP_STARTED'].includes(r.status),
                                onClick: () => openAssignModal(r),
                              },
                              {
                                key: 'booking',
                                label: 'Open booking',
                                icon: FileText,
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

      <BookingRowDetailsModal
        open={Boolean(detailsTarget)}
        row={detailsTarget}
        onClose={() => {
          if (completeTarget) return
          setDetailsTarget(null)
        }}
        canAssign={canAssign}
        canComplete={isAssigned && canCompleteTrip}
        onSaved={load}
        onAssign={(row) => {
          setDetailsTarget(null)
          openAssignModal(row)
        }}
        onComplete={(row) => setCompleteTarget(row)}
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
                assignBusy || !assignForm.vendor || !assignForm.driver || !assignForm.vehicle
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
                  onChange={(e) => setAssignForm((f) => ({ ...f, [key]: e.target.checked }))}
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
    </div>
  )
}
