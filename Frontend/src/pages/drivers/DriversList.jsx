import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Eye, FileText, Pencil, Plus, ShieldCheck, Store, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusBadge from '../../components/ui/StatusBadge'
import StatusToggle from '../../components/ui/StatusToggle'
import ActionMenu from '../../components/ui/ActionMenu'
import Avatar from '../../components/ui/Avatar'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listDrivers,
  deleteDriver,
  changeDriverStatus,
  changeDriverVerification,
  exportDriversExcel,
  exportDriversPdf,
} from '../../api/drivers'
import { listVendors } from '../../api/vendors'

const STATUS_OPTIONS = [
  { value: 'All', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
]

const AVAILABILITY_OPTIONS = [
  { value: 'All', label: 'All availability' },
  { value: 'FREE', label: 'Free' },
  { value: 'BUSY', label: 'Busy' },
]

const VERIFY_OPTIONS = [
  { value: 'All', label: 'All verification' },
  { value: 'UNVERIFIED', label: 'Unverified' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'REJECTED', label: 'Rejected' },
]

const BECAME_VENDOR_OPTIONS = [
  { value: 'All', label: 'All (vendor)' },
  { value: 'yes', label: 'Become vendor' },
  { value: 'no', label: 'Not vendor' },
]

export default function DriversList() {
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
    filterKeys: ['status', 'availability', 'verificationStatus', 'vendor', 'becameVendor'],
  })

  const [rows, setRows] = useState([])
  const [vendors, setVendors] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [exportBusy, setExportBusy] = useState('')

  const canConvert = can('drivers.convert') || can('vendors.create')

  const buildFilterParams = useCallback(() => {
    const params = {}
    if (search) params.search = search
    if (filters.status && filters.status !== 'All') params.status = filters.status
    if (filters.availability && filters.availability !== 'All') {
      params.availability = filters.availability
    }
    if (filters.verificationStatus && filters.verificationStatus !== 'All') {
      params.verificationStatus = filters.verificationStatus
    }
    if (filters.vendor && filters.vendor !== 'All') params.vendor = filters.vendor
    if (filters.becameVendor && filters.becameVendor !== 'All') {
      params.becameVendor = filters.becameVendor
    }
    return params
  }, [
    search,
    filters.status,
    filters.availability,
    filters.verificationStatus,
    filters.vendor,
    filters.becameVendor,
  ])

  const handleExport = async (kind) => {
    if (!can('drivers.view')) {
      addToast('No export permission', 'error')
      return
    }
    setExportBusy(kind)
    try {
      if (kind === 'excel') await exportDriversExcel(buildFilterParams())
      else await exportDriversPdf(buildFilterParams())
      addToast(kind === 'excel' ? 'Excel downloaded' : 'PDF downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExportBusy('')
    }
  }

  useEffect(() => {
    listVendors({ limit: 100, page: 1 })
      .then((json) => setVendors(Array.isArray(json.data) ? json.data : []))
      .catch(() => setVendors([]))
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.status && filters.status !== 'All') params.status = filters.status
      if (filters.availability && filters.availability !== 'All') {
        params.availability = filters.availability
      }
      if (filters.verificationStatus && filters.verificationStatus !== 'All') {
        params.verificationStatus = filters.verificationStatus
      }
      if (filters.vendor && filters.vendor !== 'All') params.vendor = filters.vendor
      if (filters.becameVendor && filters.becameVendor !== 'All') {
        params.becameVendor = filters.becameVendor
      }

      const json = await listDrivers(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load drivers', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [
    page,
    search,
    limit,
    filters.status,
    filters.availability,
    filters.verificationStatus,
    filters.vendor,
    filters.becameVendor,
    addToast,
    setPage,
  ])

  useEffect(() => {
    load()
  }, [load])

  const vendorFilterOptions = [
    { value: 'All', label: 'All vendors' },
    { value: 'none', label: 'Unassigned' },
    ...vendors.map((v) => ({
      value: v.code,
      label: v.name,
    })),
  ]

  return (
    <div>
      <PageHeader
        title="Drivers"
        subtitle="Register drivers, upload KYC docs, convert to vendor when needed."
        actions={
          <div className="flex gap-2 flex-wrap">
            {can('drivers.view') ? (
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
            {can('drivers.create') ? (
              <Link to="/drivers/new" className="btn btn-primary">
                <Plus size={15} /> Add Driver
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="mb-4 flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="w-full lg:max-w-xs shrink-0">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search name, phone, ID, licence..."
          />
        </div>
        <div className="flex flex-wrap gap-2 flex-1 items-center">
          <FilterDropdown
            label="Status"
            value={filters.status || 'All'}
            onChange={(v) => setFilter('status', v === 'All' ? '' : v)}
            options={STATUS_OPTIONS}
            className="w-[140px]"
          />
          <FilterDropdown
            label="Availability"
            value={filters.availability || 'All'}
            onChange={(v) => setFilter('availability', v === 'All' ? '' : v)}
            options={AVAILABILITY_OPTIONS}
            className="w-[150px]"
          />
          <FilterDropdown
            label="Verification"
            value={filters.verificationStatus || 'All'}
            onChange={(v) => setFilter('verificationStatus', v === 'All' ? '' : v)}
            options={VERIFY_OPTIONS}
            className="w-[160px]"
          />
          <FilterDropdown
            label="Vendor"
            value={filters.vendor || 'All'}
            onChange={(v) => setFilter('vendor', v === 'All' ? '' : v)}
            options={vendorFilterOptions}
            className="w-[180px]"
          />
          <FilterDropdown
            label="Become vendor"
            value={filters.becameVendor || 'All'}
            onChange={(v) => setFilter('becameVendor', v === 'All' ? '' : v)}
            options={BECAME_VENDOR_OPTIONS}
            className="w-[160px]"
          />
          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={hasActiveFilters ? 'No matches' : 'No drivers'}
            description={
              hasActiveFilters
                ? 'Try adjusting search or filters.'
                : 'Register your first driver to get started.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {[
                    'Sr. No.',
                    'Driver',
                    'ID',
                    'Vendor',
                    'Phone',
                    'Licence',
                    'Verification',
                    'Availability',
                    'Status',
                    'Become Vendor',
                    'Actions',
                  ].map((h) => (
                    <th
                      key={h}
                      className="px-4 py-2.5 text-left text-[11px] font-semibold text-text-secondary uppercase tracking-wide"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const code = row.code
                  const becameVendor = Boolean(row.convertedVendor?.code || row.becameVendor)
                  return (
                    <tr key={code} className="border-b border-border last:border-0 hover:bg-surface-muted">
                      <td className="px-4 py-3 text-[12px] font-medium text-text-secondary w-16">
                        {(page - 1) * limit + index + 1}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="flex items-center gap-2 text-left"
                          onClick={() => navigate(`/drivers/${code}`)}
                        >
                          <Avatar name={row.name} size="sm" />
                          <div>
                            <p className="text-[13px] font-medium text-primary hover:underline">
                              {row.name}
                            </p>
                            <p className="text-[11px] text-text-secondary">{row.email}</p>
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[12px] font-semibold tracking-wide text-primary">
                        {row.uniqueId || '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px] font-medium text-primary">
                        {row.vendor?.name || '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">{row.phone || '—'}</td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">
                        {row.licenseNumber || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={row.verificationStatus || 'UNVERIFIED'} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={row.availability === 'BUSY' ? 'BUSY' : 'FREE'} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusToggle
                          status={row.status || 'ACTIVE'}
                          disabled={!can('drivers.status') || becameVendor}
                          onChange={async (next) => {
                            try {
                              await changeDriverStatus(code, next)
                              addToast(`Marked ${next.toLowerCase()}`, 'success')
                              load()
                            } catch (err) {
                              addToast(err.message, 'error')
                            }
                          }}
                        />
                      </td>
                      <td className="px-4 py-3">
                        {becameVendor ? (
                          <Link
                            to={`/vendors/${row.convertedVendor.code}`}
                            className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15"
                          >
                            Become Vendor
                          </Link>
                        ) : (
                          <span className="text-[12px] text-text-secondary">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <ActionMenu
                          items={[
                            {
                              key: 'view',
                              label: 'View',
                              icon: Eye,
                              onClick: () => navigate(`/drivers/${code}`),
                            },
                            {
                              key: 'edit',
                              label: 'Edit',
                              icon: Pencil,
                              tone: 'primary',
                              hidden: !can('drivers.edit') || becameVendor,
                              onClick: () => navigate(`/drivers/${code}/edit`),
                            },
                            {
                              key: 'convert',
                              label: 'Become Vendor',
                              icon: Store,
                              tone: 'primary',
                              hidden: !canConvert || becameVendor,
                              onClick: () => navigate(`/drivers/${code}/become-vendor`),
                            },
                            {
                              key: 'verify',
                              label: 'Mark verified',
                              icon: ShieldCheck,
                              tone: 'primary',
                              hidden:
                                !can('drivers.verify') ||
                                row.verificationStatus === 'VERIFIED' ||
                                becameVendor,
                              onClick: async () => {
                                try {
                                  await changeDriverVerification(code, 'VERIFIED')
                                  addToast('Driver verified', 'success')
                                  load()
                                } catch (err) {
                                  addToast(err.message, 'error')
                                }
                              },
                            },
                            {
                              key: 'delete',
                              label: 'Delete',
                              icon: Trash2,
                              tone: 'danger',
                              hidden: !can('drivers.delete'),
                              onClick: () => setDeleteTarget(row),
                            },
                          ]}
                        />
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
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Driver"
        message={`Delete "${deleteTarget?.name}"? This cannot be undone.`}
        onConfirm={async () => {
          try {
            await deleteDriver(deleteTarget.code)
            addToast('Driver deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
