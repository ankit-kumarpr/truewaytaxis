import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
import StatusToggle from '../../components/ui/StatusToggle'
import ActionMenu from '../../components/ui/ActionMenu'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useListQuery } from '../../hooks/useListQuery'
import {
  listVendors,
  deleteVendor,
  changeVendorStatus,
  exportVendorsExcel,
} from '../../api/vendors'
import { listVendorTypes } from '../../api/vendorTypes'

const STATUS_OPTIONS = [
  { value: 'All', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
]

export default function Vendors() {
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
    filterKeys: ['status', 'vendorType', 'city', 'state'],
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [vendorTypes, setVendorTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [cityInput, setCityInput] = useState(filters.city || '')
  const [stateInput, setStateInput] = useState(filters.state || '')

  useEffect(() => {
    setCityInput(filters.city || '')
    setStateInput(filters.state || '')
  }, [filters.city, filters.state])

  useEffect(() => {
    listVendorTypes({ limit: 100, page: 1 })
      .then((json) => setVendorTypes(Array.isArray(json.data) ? json.data : []))
      .catch(() => setVendorTypes([]))
  }, [])

  useEffect(() => {
    const t = setTimeout(() => {
      if ((cityInput || '').trim() !== (filters.city || '')) {
        setFilter('city', cityInput.trim())
      }
    }, 400)
    return () => clearTimeout(t)
  }, [cityInput, filters.city, setFilter])

  useEffect(() => {
    const t = setTimeout(() => {
      if ((stateInput || '').trim() !== (filters.state || '')) {
        setFilter('state', stateInput.trim())
      }
    }, 400)
    return () => clearTimeout(t)
  }, [stateInput, filters.state, setFilter])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.status) params.status = filters.status
      if (filters.vendorType) params.vendorType = filters.vendorType
      if (filters.city) params.city = filters.city
      if (filters.state) params.state = filters.state

      const json = await listVendors(params)
      setRows(Array.isArray(json.data) ? json.data : [])
      setPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? limit,
      })

      const pages = Math.max(1, json.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load vendors', 'error')
      setRows([])
      setPagination({ total: 0, pages: 1, limit })
    } finally {
      setLoading(false)
    }
  }, [
    page,
    search,
    limit,
    filters.status,
    filters.vendorType,
    filters.city,
    filters.state,
    addToast,
    setPage,
  ])

  useEffect(() => {
    load()
  }, [load])

  const handleExport = async () => {
    setExporting(true)
    try {
      const params = {}
      if (search) params.search = search
      if (filters.status) params.status = filters.status
      if (filters.vendorType) params.vendorType = filters.vendorType
      if (filters.city) params.city = filters.city
      if (filters.state) params.state = filters.state
      await exportVendorsExcel(params)
      addToast('Excel downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Vendors"
        subtitle="Register and manage vendors with filters and Excel export."
        actions={
          <div className="flex flex-wrap gap-2">
            {can('vendors.view') && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={exporting}
                onClick={handleExport}
              >
                <Download size={15} /> {exporting ? 'Exporting…' : 'Export Excel'}
              </button>
            )}
            {can('vendors.create') && (
              <Link to="/vendors/new" className="btn btn-primary">
                <Plus size={15} /> Register Vendor
              </Link>
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="w-full lg:max-w-xs shrink-0">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search name, phone, email, GST..."
          />
        </div>
        <div className="flex flex-wrap gap-2 flex-1 items-center">
          <FilterDropdown
            label="Vendor type"
            value={filters.vendorType || 'All'}
            onChange={(v) => setFilter('vendorType', v)}
            options={[
              { value: 'All', label: 'All types' },
              ...vendorTypes.map((t) => ({
                value: t._id || t.id,
                label: t.name,
              })),
            ]}
            className="w-[150px]"
          />
          <FilterDropdown
            label="Status"
            value={filters.status || 'All'}
            onChange={(v) => setFilter('status', v)}
            options={STATUS_OPTIONS}
            className="w-[140px]"
          />
          <div className="w-[130px]">
            <input
              className="form-input"
              placeholder="City"
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              aria-label="City"
            />
          </div>
          <div className="w-[130px]">
            <input
              className="form-input"
              placeholder="State"
              value={stateInput}
              onChange={(e) => setStateInput(e.target.value)}
              aria-label="State"
            />
          </div>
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
            title={hasActiveFilters ? 'No matches' : 'No vendors'}
            description={
              hasActiveFilters
                ? 'Try adjusting search or filters.'
                : 'Register your first vendor to get started.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Vendor', 'ID', 'Type', 'Phone', 'City', 'Status', 'Actions'].map((h) => (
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
                  const openVendor = () => {
                    if (!code) {
                      addToast('Vendor code missing — refresh the list', 'error')
                      return
                    }
                    navigate(`/vendors/${code}`)
                  }
                  return (
                    <tr key={code || row.email || index} className="border-b border-border last:border-0 hover:bg-surface-muted">
                      <td className="px-4 py-3 text-[12px] font-medium text-text-secondary w-16">
                        {(page - 1) * limit + index + 1}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="text-left"
                          onClick={openVendor}
                        >
                          <p className="text-[13px] font-medium text-primary hover:underline">
                            {row.name}
                          </p>
                          <p className="text-[11px] text-text-secondary">{row.email || '—'}</p>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[12px] font-semibold tracking-wide text-primary">
                        {row.uniqueId || '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">
                        {row.vendorType?.name || '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">{row.phone || '—'}</td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">
                        {row.address?.city || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusToggle
                          status={row.status || 'ACTIVE'}
                          disabled={!can('vendors.status') && !can('vendors.verify')}
                          onChange={async (next) => {
                            try {
                              await changeVendorStatus(code, next)
                              addToast(`Marked ${next.toLowerCase()}`, 'success')
                              load()
                            } catch (err) {
                              addToast(err.message, 'error')
                            }
                          }}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <ActionMenu
                          items={[
                            {
                              key: 'view',
                              label: 'View',
                              icon: Eye,
                              onClick: openVendor,
                            },
                            {
                              key: 'edit',
                              label: 'Edit',
                              icon: Pencil,
                              tone: 'primary',
                              hidden: !can('vendors.edit'),
                              onClick: () => {
                                if (!code) {
                                  addToast('Vendor code missing — refresh the list', 'error')
                                  return
                                }
                                navigate(`/vendors/${code}/edit`)
                              },
                            },
                            {
                              key: 'delete',
                              label: 'Delete',
                              icon: Trash2,
                              tone: 'danger',
                              hidden: !can('vendors.delete'),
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
        title="Delete Vendor"
        message={`Delete "${deleteTarget?.name}"? This cannot be undone.`}
        onConfirm={async () => {
          try {
            await deleteVendor(deleteTarget.code)
            addToast('Vendor deleted', 'success')
            load()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
      />
    </div>
  )
}
