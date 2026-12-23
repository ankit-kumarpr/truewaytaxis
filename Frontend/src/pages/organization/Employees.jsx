import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Eye, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import SearchInput from '../../components/ui/SearchInput'
import FilterDropdown from '../../components/ui/FilterDropdown'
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
  listStaff,
  deleteStaff,
  updateStaff,
  exportStaffExcel,
  exportStaffPdf,
} from '../../api/staff'
import { listDepartments } from '../../api/departments'
import { listDesignations } from '../../api/designations'

const STATUS_OPTIONS = [
  { value: 'All', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'BLOCKED', label: 'Blocked' },
]

export default function Employees() {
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
    filterKeys: ['status', 'department', 'designation'],
  })

  const [rows, setRows] = useState([])
  const [pagination, setPagination] = useState({ total: 0, pages: 1, limit: 10 })
  const [departments, setDepartments] = useState([])
  const [designations, setDesignations] = useState([])
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [statusBusyId, setStatusBusyId] = useState(null)
  const [exportBusy, setExportBusy] = useState('')

  const buildFilterParams = useCallback(() => {
    const params = {}
    if (search) params.search = search
    if (filters.status) params.status = filters.status
    if (filters.department) params.department = filters.department
    if (filters.designation) params.designation = filters.designation
    return params
  }, [search, filters.status, filters.department, filters.designation])

  const handleExport = async (kind) => {
    if (!can('staff.view')) {
      addToast('No export permission', 'error')
      return
    }
    setExportBusy(kind)
    try {
      if (kind === 'excel') await exportStaffExcel(buildFilterParams())
      else await exportStaffPdf(buildFilterParams())
      addToast(kind === 'excel' ? 'Excel downloaded' : 'PDF downloaded', 'success')
    } catch (err) {
      addToast(err.message || 'Export failed', 'error')
    } finally {
      setExportBusy('')
    }
  }

  useEffect(() => {
    listDepartments({ limit: 100 })
      .then((json) => setDepartments(Array.isArray(json.data) ? json.data : []))
      .catch(() => setDepartments([]))
  }, [])

  useEffect(() => {
    const params = { limit: 100 }
    if (filters.department) params.department = filters.department
    listDesignations(params)
      .then((json) => setDesignations(Array.isArray(json.data) ? json.data : []))
      .catch(() => setDesignations([]))
  }, [filters.department])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, limit }
      if (search) params.search = search
      if (filters.status) params.status = filters.status
      if (filters.department) params.department = filters.department
      if (filters.designation) params.designation = filters.designation

      const staffRes = await listStaff(params)
      setRows(Array.isArray(staffRes.data) ? staffRes.data : [])
      setPagination({
        total: staffRes.pagination?.total ?? 0,
        pages: Math.max(1, staffRes.pagination?.pages ?? 1),
        limit: staffRes.pagination?.limit ?? limit,
      })

      const pages = Math.max(1, staffRes.pagination?.pages ?? 1)
      if (page > pages) setPage(pages)
    } catch (err) {
      addToast(err.message || 'Failed to load employees', 'error')
      setRows([])
      setPagination({ total: 0, pages: 1, limit })
    } finally {
      setLoading(false)
    }
  }, [page, search, limit, filters.status, filters.department, filters.designation, addToast, setPage])

  useEffect(() => {
    load()
  }, [load])

  const departmentOptions = useMemo(
    () => [
      { value: 'All', label: 'All departments' },
      ...departments.map((d) => ({ value: d._id || d.id, label: d.name })),
    ],
    [departments]
  )

  const designationOptions = useMemo(
    () => [
      { value: 'All', label: 'All designations' },
      ...designations.map((d) => ({ value: d._id || d.id, label: d.name })),
    ],
    [designations]
  )

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteStaff(deleteTarget._id || deleteTarget.id)
      addToast('Employee deleted', 'success')
      setDeleteTarget(null)
      load()
    } catch (err) {
      addToast(err.message || 'Delete failed', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const handleStatusToggle = async (row, nextStatus) => {
    const id = row._id || row.id
    setStatusBusyId(id)
    // Optimistic UI
    setRows((prev) =>
      prev.map((r) => ((r._id || r.id) === id ? { ...r, status: nextStatus } : r))
    )
    try {
      await updateStaff(id, { status: nextStatus })
      addToast(`Marked ${nextStatus === 'ACTIVE' ? 'active' : 'inactive'}`, 'success')
    } catch (err) {
      setRows((prev) =>
        prev.map((r) => ((r._id || r.id) === id ? { ...r, status: row.status } : r))
      )
      addToast(err.message || 'Status update failed', 'error')
    } finally {
      setStatusBusyId(null)
    }
  }

  const idOf = (row) => row._id || row.id

  return (
    <div>
      <PageHeader
        title="Employees"
        subtitle="Manage staff accounts and access."
        actions={
          <div className="flex gap-2 flex-wrap">
            {can('staff.view') ? (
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
            {can('staff.create') ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate('/employees/new')}
              >
                <Plus size={15} /> Add Employee
              </button>
            ) : null}
          </div>
        }
      />

      <div className="mb-4 flex flex-col lg:flex-row gap-3 lg:items-center">
        <div className="w-full lg:max-w-xs">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search name, email, phone..."
          />
        </div>
        <div className="flex flex-wrap gap-2 flex-1">
          <FilterDropdown
            label="Status"
            value={filters.status || 'All'}
            onChange={(v) => setFilter('status', v)}
            options={STATUS_OPTIONS}
            className="w-full sm:w-40"
          />
          <FilterDropdown
            label="Department"
            value={filters.department || 'All'}
            onChange={(v) => setFilters({ department: v, designation: 'All' })}
            options={departmentOptions}
            className="w-full sm:w-44"
          />
          <FilterDropdown
            label="Designation"
            value={filters.designation || 'All'}
            onChange={(v) => setFilter('designation', v)}
            options={designationOptions}
            className="w-full sm:w-44"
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
            title={hasActiveFilters ? 'No matches' : 'No employees'}
            description={
              hasActiveFilters
                ? 'Try adjusting search or filters.'
                : 'Register your first staff member.'
            }
            action={
              can('staff.create') && !hasActiveFilters ? (
                <Link to="/employees/new" className="btn btn-primary mt-3">
                  <Plus size={15} /> Register employee
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr className="border-b border-border bg-surface-muted">
                  {['Sr. No.', 'Employee', 'ID', 'Phone', 'Department', 'Designation', 'Status', 'Docs', 'Actions'].map((h) => (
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
                  const id = idOf(row)
                  const srNo = (page - 1) * limit + index + 1
                  return (
                    <tr key={id} className="border-b border-border last:border-0 hover:bg-surface-muted">
                      <td className="px-4 py-3 text-[12px] font-medium text-text-secondary w-16">
                        {srNo}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="flex items-center gap-2 text-left"
                          onClick={() => can('staff.view') && navigate(`/employees/${id}`)}
                        >
                          <Avatar name={row.name} size="sm" />
                          <div>
                            <p className="text-[13px] font-medium text-text hover:text-primary">{row.name}</p>
                            <p className="text-[11px] text-text-secondary">{row.email}</p>
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[12px] font-semibold tracking-wide text-primary">
                        {row.uniqueId || '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">{row.phone}</td>
                      <td className="px-4 py-3 text-[12px]">{row.department?.name || '—'}</td>
                      <td className="px-4 py-3 text-[12px]">{row.designation?.name || '—'}</td>
                      <td className="px-4 py-3">
                        <StatusToggle
                          status={row.status || 'ACTIVE'}
                          busy={statusBusyId === id}
                          disabled={!can('staff.edit')}
                          onChange={(next) => handleStatusToggle(row, next)}
                        />
                      </td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">
                        {(row.documents || []).length}
                      </td>
                      <td className="px-4 py-3">
                        <ActionMenu
                          items={[
                            {
                              key: 'view',
                              label: 'View',
                              icon: Eye,
                              tone: 'info',
                              hidden: !can('staff.view'),
                              onClick: () => navigate(`/employees/${id}`),
                            },
                            {
                              key: 'edit',
                              label: 'Edit',
                              icon: Pencil,
                              tone: 'primary',
                              hidden: !can('staff.edit'),
                              onClick: () => navigate(`/employees/${id}/edit`),
                            },
                            {
                              key: 'delete',
                              label: 'Delete',
                              icon: Trash2,
                              tone: 'danger',
                              hidden: !can('staff.delete'),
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
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete Employee"
        message={`Delete "${deleteTarget?.name}"? This cannot be undone.`}
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        onConfirm={handleDelete}
      />
    </div>
  )
}
