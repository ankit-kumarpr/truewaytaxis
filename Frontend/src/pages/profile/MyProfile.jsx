import { Building2, Briefcase, Mail, Phone, Shield } from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import Avatar from '../../components/ui/Avatar'
import StatusBadge from '../../components/ui/StatusBadge'
import { useAuth } from '../../context/AuthContext'

export default function MyProfile() {
  const { user, isSuperAdmin, permissions } = useAuth()

  const addr = user?.address || {}
  const addressLine = [addr.street, addr.locality, addr.city, addr.state, addr.pincode]
    .filter(Boolean)
    .join(', ')

  return (
    <div>
      <PageHeader
        title="My profile"
        subtitle="Your account details. Module access is controlled by designation and permissions."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 max-w-5xl mx-auto">
        <div className="card p-5 lg:col-span-1 h-fit">
          <div className="flex items-center gap-3 mb-4">
            <Avatar name={user?.name || user?.email || 'U'} size="lg" />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-text truncate">{user?.name || '—'}</p>
              {user?.uniqueId ? (
                <p className="text-[12px] font-semibold tracking-wide text-primary mt-0.5">
                  {user.uniqueId}
                </p>
              ) : null}
              <div className="mt-1.5">
                <StatusBadge status={user?.status || 'ACTIVE'} />
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-[12px]">
            <p className="flex items-center gap-2 text-text-secondary">
              <Mail size={13} className="shrink-0 text-primary" />
              <span className="break-all">{user?.email || '—'}</span>
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Phone size={13} className="shrink-0 text-primary" />
              {user?.phone || '—'}
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Building2 size={13} className="shrink-0 text-primary" />
              {user?.department?.name || 'No department'}
            </p>
            <p className="flex items-center gap-2 text-text-secondary">
              <Briefcase size={13} className="shrink-0 text-primary" />
              {user?.designation?.name || (isSuperAdmin ? 'Super admin' : 'No designation')}
            </p>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-3">Account</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
              {[
                ['Name', user?.name],
                ['Email', user?.email],
                ['Phone', user?.phone],
                ['Department', user?.department?.name],
                ['Designation', user?.designation?.name],
                ['Address', addressLine],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-lg bg-surface-muted border border-border px-3 py-2.5"
                >
                  <p className="text-[11px] text-text-secondary mb-0.5">{label}</p>
                  <p className="font-medium break-words">{value || '—'}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold text-text mb-2 flex items-center gap-2">
              <Shield size={15} className="text-primary" /> Access
            </h3>
            <p className="text-[13px] text-text-secondary mb-3">
              {isSuperAdmin
                ? 'You have full access (super admin).'
                : `You currently have ${(permissions || []).length} permission keys from your designation and overrides.`}
            </p>
            {!isSuperAdmin && (permissions || []).length > 0 ? (
              <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                {(permissions || []).slice(0, 80).map((key) => (
                  <span
                    key={key}
                    className="text-[10px] px-2 py-0.5 rounded-full bg-primary-light text-primary font-mono"
                  >
                    {key}
                  </span>
                ))}
                {(permissions || []).length > 80 ? (
                  <span className="text-[11px] text-text-secondary">
                    +{(permissions || []).length - 80} more
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
