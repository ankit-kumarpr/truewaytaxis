import { useMemo } from 'react'

/**
 * mode: 'template' — designation checkboxes (selectedKeys)
 * mode: 'override' — employee grant/deny on top of baseKeys
 */
export default function PermissionMatrix({
  groups = [],
  mode = 'template',
  selectedKeys = [],
  onChangeSelected,
  baseKeys = [],
  grantKeys = [],
  denyKeys = [],
  onChangeOverrides,
  disabled = false,
}) {
  const selected = useMemo(() => new Set(selectedKeys || []), [selectedKeys])
  const base = useMemo(() => new Set(baseKeys || []), [baseKeys])
  const grant = useMemo(() => new Set(grantKeys || []), [grantKeys])
  const deny = useMemo(() => new Set(denyKeys || []), [denyKeys])

  const toggleTemplate = (key) => {
    if (disabled || !onChangeSelected) return
    const next = new Set(selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    onChangeSelected([...next])
  }

  const setGroupTemplate = (keys, checked) => {
    if (disabled || !onChangeSelected) return
    const next = new Set(selected)
    keys.forEach((k) => {
      if (checked) next.add(k)
      else next.delete(k)
    })
    onChangeSelected([...next])
  }

  const setOverride = (key, state) => {
    if (disabled || !onChangeOverrides) return
    const nextGrant = new Set(grant)
    const nextDeny = new Set(deny)
    nextGrant.delete(key)
    nextDeny.delete(key)
    if (state === 'grant') nextGrant.add(key)
    if (state === 'deny') nextDeny.add(key)
    onChangeOverrides({ grant: [...nextGrant], deny: [...nextDeny] })
  }

  const overrideState = (key) => {
    if (deny.has(key)) return 'deny'
    if (grant.has(key)) return 'grant'
    return 'inherit'
  }

  const effectiveOn = (key) => {
    if (deny.has(key)) return false
    if (grant.has(key)) return true
    return base.has(key)
  }

  if (!groups.length) {
    return <p className="text-[13px] text-text-secondary">No permission catalog loaded.</p>
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const perms = group.permissions || []
        const keys = perms.map((p) => p.key)
        const allOn =
          mode === 'template'
            ? keys.length > 0 && keys.every((k) => selected.has(k))
            : false
        const someOn =
          mode === 'template' ? keys.some((k) => selected.has(k)) && !allOn : false

        return (
          <div key={group.key} className="rounded-xl border border-border overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-3 py-2.5 bg-surface-muted border-b border-border">
              <div>
                <p className="text-[13px] font-semibold text-text">{group.label}</p>
                <p className="text-[11px] text-text-secondary">{keys.length} permissions</p>
              </div>
              {mode === 'template' && (
                <label className="flex items-center gap-2 text-[12px] text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allOn}
                    ref={(el) => {
                      if (el) el.indeterminate = someOn
                    }}
                    disabled={disabled}
                    onChange={(e) => setGroupTemplate(keys, e.target.checked)}
                  />
                  Select all
                </label>
              )}
            </div>
            <div className="divide-y divide-border">
              {perms.map((perm) => (
                <div
                  key={perm.key}
                  className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-text font-medium">{perm.label}</p>
                    <p className="text-[11px] text-text-secondary font-mono">{perm.key}</p>
                  </div>

                  {mode === 'template' ? (
                    <label className="flex items-center gap-2 text-[12px] cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={selected.has(perm.key)}
                        disabled={disabled}
                        onChange={() => toggleTemplate(perm.key)}
                      />
                      Allow
                    </label>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                          effectiveOn(perm.key)
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {effectiveOn(perm.key) ? 'ON' : 'OFF'}
                        {base.has(perm.key) ? ' · base' : ''}
                      </span>
                      <select
                        className="form-input py-1.5 text-[12px] w-[120px]"
                        value={overrideState(perm.key)}
                        disabled={disabled}
                        onChange={(e) => setOverride(perm.key, e.target.value)}
                      >
                        <option value="inherit">Inherit</option>
                        <option value="grant">Grant</option>
                        <option value="deny">Deny</option>
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
