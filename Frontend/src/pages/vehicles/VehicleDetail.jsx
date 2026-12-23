import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { getVehicle, deleteVehicle } from '../../api/vehicles'

function Tile({ label, value }) {
  if (!value) return null
  return (
    <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
      <p className="text-[11px] text-text-secondary mb-0.5">{label}</p>
      <p className="text-[13px] font-medium text-text break-words">{value}</p>
    </div>
  )
}

export default function VehicleDetail() {
  const { code } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const { addToast } = useToast()

  const [vehicle, setVehicle] = useState(null)
  const [loading, setLoading] = useState(true)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!code || code === 'undefined' || !String(code).startsWith('veh_')) {
      addToast('Invalid vehicle link', 'error')
      navigate('/vehicles', { replace: true })
      return
    }
    ;(async () => {
      setLoading(true)
      try {
        const json = await getVehicle(code)
        setVehicle(json.data || null)
      } catch (err) {
        setVehicle(null)
        addToast(err.message || 'Failed to load vehicle', 'error')
      } finally {
        setLoading(false)
      }
    })()
  }, [code, addToast, navigate])

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  if (!vehicle) {
    return (
      <div className="card p-8 text-center">
        <p className="text-text-secondary mb-4">Vehicle not found.</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/vehicles')}>
          Back to list
        </button>
      </div>
    )
  }

  const title = vehicle.makerModel || vehicle.manufacturer || vehicle.vehicleNumber

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium tracking-wide">{vehicle.vehicleNumber}</span>
            {vehicle.uniqueId && <span className="text-text-secondary">· {vehicle.uniqueId}</span>}
            <StatusBadge status={vehicle.status} />
          </span>
        }
        actions={
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/vehicles')}>
              <ArrowLeft size={14} /> Back
            </button>
            {can('vehicles.edit') && (
              <Link to={`/vehicles/${vehicle.code}/edit`} className="btn btn-primary">
                <Pencil size={14} /> Edit
              </Link>
            )}
            {can('vehicles.delete') && (
              <button type="button" className="btn btn-secondary text-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} /> Delete
              </button>
            )}
          </div>
        }
      />

      <div className="space-y-4 max-w-4xl">
        <div className="card p-5">
          <h3 className="text-[14px] font-semibold mb-3">Overview</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Tile label="Category" value={vehicle.category?.name} />
            <Tile
              label="Vendor"
              value={
                vehicle.vendor?.name
                  ? `${vehicle.vendor.name}${vehicle.vendor.uniqueId ? ` (${vehicle.vendor.uniqueId})` : ''}`
                  : '—'
              }
            />
            <Tile
              label="Driver"
              value={
                vehicle.driver?.name
                  ? `${vehicle.driver.name}${vehicle.driver.uniqueId ? ` (${vehicle.driver.uniqueId})` : ''}`
                  : '—'
              }
            />
            <Tile label="Owner" value={vehicle.ownerName} />
            <Tile label="Manufacturer" value={vehicle.manufacturer} />
            <Tile label="Model" value={vehicle.makerModel} />
            <Tile label="Fuel" value={vehicle.fuelType} />
            <Tile label="Class" value={vehicle.vehicleClass} />
            <Tile label="Color" value={vehicle.color} />
            <Tile label="Registration date" value={vehicle.registrationDate} />
            <Tile label="Chassis" value={vehicle.chassisNumber} />
            <Tile label="Engine" value={vehicle.engineNumber} />
            <Tile label="Insurance upto" value={vehicle.insuranceValidity} />
            <Tile label="Fitness upto" value={vehicle.fitnessUpto} />
            <Tile label="PUCC upto" value={vehicle.puccUpto} />
            <Tile label="RTO" value={vehicle.rtoName} />
            <Tile label="Emission" value={vehicle.emissionNorms} />
            <Tile label="RC status" value={vehicle.rcStatus} />
          </div>
        </div>

        {Array.isArray(vehicle.images) && vehicle.images.length > 0 && (
          <div className="card p-5">
            <h3 className="text-[14px] font-semibold mb-3">Images</h3>
            <div className="flex flex-wrap gap-3">
              {vehicle.images.map((img) => (
                <a
                  key={img.id || img.url}
                  href={img.url}
                  target="_blank"
                  rel="noreferrer"
                  className="w-28 h-28 rounded-lg overflow-hidden border border-border block"
                >
                  <img src={img.url} alt="" className="w-full h-full object-cover" />
                </a>
              ))}
            </div>
          </div>
        )}

        {Array.isArray(vehicle.rcDisplayRows) && vehicle.rcDisplayRows.length > 0 && (
          <div className="card p-5">
            <h3 className="text-[14px] font-semibold mb-1">Full RC data</h3>
            {vehicle.rcFetchedAt && (
              <p className="text-[11px] text-text-secondary mb-3">
                Fetched {new Date(vehicle.rcFetchedAt).toLocaleString()}
              </p>
            )}
            <div className="divide-y divide-border rounded-lg border border-border overflow-hidden">
              {vehicle.rcDisplayRows.map((row) => (
                <div key={row.key} className="grid grid-cols-2 gap-2 px-3 py-2 text-[12px] bg-white">
                  <span className="text-text-secondary">{row.label}</span>
                  <span className="font-medium break-words">{row.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <ConfirmationDialog
        open={confirmDelete}
        title="Delete vehicle?"
        message={`Remove ${vehicle.vehicleNumber}? This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteVehicle(vehicle.code)
            addToast('Vehicle deleted', 'success')
            navigate('/vehicles')
          } catch (err) {
            addToast(err.message || 'Delete failed', 'error')
          }
        }}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  )
}
