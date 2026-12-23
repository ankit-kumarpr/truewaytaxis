import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Eye, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusBadge from '../../components/ui/StatusBadge'
import StatusToggle from '../../components/ui/StatusToggle'
import ActionMenu from '../../components/ui/ActionMenu'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listVehicles,
  deleteVehicle,
  changeVehicleStatus,
  exportVehiclesExcel,
  exportVehiclesPdf,
} from '../../api/vehicles'
import { listCarCategories } from '../../api/carCategories'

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

export default function VehiclesList() {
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
    filterKeys: ['status', 'availability', 'category'],
  })

  const [rows, setRows] = useState([])
  const [categories, setCategories] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [exportBusy, setExportBusy] = useState('')

  const buildFilterParams = useCallback(() => {
    const params = {}
    if (search) params.search = search
    if (filters.status) params.status = filters.status
    if (filters.availability) params.availability = filters.availability
    if (filters.category) params.category = filters.category
    return params
  }, [search, filters.status, filters.availability, filters.category])

  const handleExport = async (kind) => {
    if (!can('vehicles.view')) {
      addToast('No export permission', 'error')
      return
    }
    setExportBusy(kind)
    try {
      if (kind === 'excel') await exportVehiclesExcel(buildFilterParams())
      else await exportVehiclesPdf(buildFilterParams())
      addToast(kind === 'excel' ? 'Excel downloaded' : 'PDF downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExportBusy('')
    }
  }

  useEffect(() => {
    listCarCategories({ limit: 100, page: 1, status: 'ACTIVE' })
      .then((json) => setCategories(Array.isArray(json.data) ? json.data : []))
      .catch(() => setCategories([]))
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.status) params.status = filters.status
      if (filters.availability) params.availability = filters.availability
      if (filters.category) params.category = filters.category

      const json = await listVehicles(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })
      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load vehicles', 'error')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [page, search, limit, filters.status, filters.availability, filters.category, setPage, addToast])

  useEffect(() => {
    load()
  }, [load])

  const categoryOptions = [
    { value: 'All', label: 'All categories' },
    ...categories.map((c) => ({ value: c._id, label: c.name })),
  ]

  return (
    <div>
      <PageHeader
        title="Vehicles"
        subtitle="Fleet vehicles with RC autofill from RegCheck."
        actions={
          <div className="flex gap-2 flex-wrap">
            {can('vehicles.view') ? (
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
            {can('vehicles.create') ? (
              <button type="button" className="btn btn-primary" onClick={() => navigate('/vehicles/new')}>
                <Plus size={15} /> Add Vehicle
              </button>
            ) : null}
          </div>
        }
      />

      <div className="flex flex-col sm:flex-row gap-3 mb-4 flex-wrap">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search number, model, owner…"
          className="flex-1 max-w-sm"
        />
        <FilterDropdown
          value={filters.status || 'All'}
          onChange={(v) => setFilter('status', v === 'All' ? '' : v)}
          options={STATUS_OPTIONS}
        />
        <FilterDropdown
          value={filters.availability || 'All'}
          onChange={(v) => setFilter('availability', v === 'All' ? '' : v)}
          options={AVAILABILITY_OPTIONS}
        />
        <FilterDropdown
          value={filters.category || 'All'}
          onChange={(v) => setFilter('category', v === 'All' ? '' : v)}
          options={categoryOptions}
        />
        {hasActiveFilters && (
          <button type="button" className="btn btn-secondary" onClick={clearFilters}>
            Clear
          </button>
        )}
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-text-secondary">Loading…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No vehicles"
            description="Register a vehicle with its number and category."
            action={
              can('vehicles.create') ? (
                <button type="button" className="btn btn-primary" onClick={() => navigate('/vehicles/new')}>
                  <Plus size={15} /> Add Vehicle
                </button>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-[11px] uppercase tracking-wide text-text-secondary">
                  <th className="px-4 py-3 font-medium">Sr. No.</th>
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Vehicle</th>
                  <th className="px-4 py-3 font-medium">Number</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Vendor</th>
                  <th className="px-4 py-3 font-medium">Driver</th>
                  <th className="px-4 py-3 font-medium">Fuel</th>
                  <th className="px-4 py-3 font-medium">Availability</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium w-12" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, index) => (
                  <tr key={r.code} className="border-b border-border last:border-0 hover:bg-surface-muted/50">
                    <td className="px-4 py-3 text-[12px] text-text-secondary">
                      {(page - 1) * limit + index + 1}
                    </td>
                    <td className="px-4 py-3">
                      <Link to={`/vehicles/${r.code}`} className="text-primary font-medium text-[12px]">
                        {r.uniqueId || r.code}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[13px]">{r.makerModel || r.manufacturer || '—'}</p>
                      <p className="text-[11px] text-text-secondary">{r.ownerName || r.vehicleClass || ''}</p>
                    </td>
                    <td className="px-4 py-3 text-[12px] font-medium tracking-wide">{r.vehicleNumber}</td>
                    <td className="px-4 py-3 text-[12px]">{r.category?.name || '—'}</td>
                    <td className="px-4 py-3 text-[12px]">{r.vendor?.name || '—'}</td>
                    <td className="px-4 py-3 text-[12px]">{r.driver?.name || '—'}</td>
                    <td className="px-4 py-3 text-[12px] text-text-secondary">{r.fuelType || '—'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.availability === 'BUSY' ? 'BUSY' : 'FREE'} />
                    </td>
                    <td className="px-4 py-3">
                      {can('vehicles.status') ? (
                        <StatusToggle
                          status={r.status}
                          onChange={async (next) => {
                            try {
                              await changeVehicleStatus(r.code, next)
                              addToast(`Marked ${next}`, 'success')
                              load()
                            } catch (err) {
                              addToast(err.message || 'Status update failed', 'error')
                            }
                          }}
                        />
                      ) : (
                        <StatusBadge status={r.status} />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <ActionMenu
                        items={[
                          {
                            key: 'view',
                            label: 'View',
                            icon: Eye,
                            onClick: () => navigate(`/vehicles/${r.code}`),
                          },
                          {
                            key: 'edit',
                            label: 'Edit',
                            icon: Pencil,
                            tone: 'primary',
                            hidden: !can('vehicles.edit'),
                            onClick: () => navigate(`/vehicles/${r.code}/edit`),
                          },
                          {
                            key: 'delete',
                            label: 'Delete',
                            icon: Trash2,
                            tone: 'danger',
                            hidden: !can('vehicles.delete'),
                            onClick: () => setDeleteTarget(r),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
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
        open={Boolean(deleteTarget)}
        title="Delete vehicle?"
        message={
          deleteTarget
            ? `Remove ${deleteTarget.vehicleNumber}${deleteTarget.uniqueId ? ` (${deleteTarget.uniqueId})` : ''}? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteVehicle(deleteTarget.code)
            addToast('Vehicle deleted', 'success')
            setDeleteTarget(null)
            load()
          } catch (err) {
            addToast(err.message || 'Delete failed', 'error')
          }
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}
