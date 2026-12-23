/**
 * Compact ACTIVE / INACTIVE switch.
 * BLOCKED (or unknown) shows a disabled-looking switch + label.
 */
export default function StatusToggle({
  status = 'ACTIVE',
  onChange,
  disabled = false,
  busy = false,
}) {
  const isActive = String(status).toUpperCase() === 'ACTIVE'
  const isBlocked = String(status).toUpperCase() === 'BLOCKED'
  const locked = disabled || busy || isBlocked

  return (
    <button
      type="button"
      disabled={locked}
      title={
        isBlocked
          ? 'Blocked — change from edit page'
          : isActive
            ? 'Active — click to deactivate'
            : 'Inactive — click to activate'
      }
      onClick={() => {
        if (locked || !onChange) return
        onChange(isActive ? 'INACTIVE' : 'ACTIVE')
      }}
      className={`inline-flex items-center gap-2 group ${locked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
          isBlocked
            ? 'bg-danger/40'
            : isActive
              ? 'bg-success'
              : 'bg-[#D1D5DB]'
        } ${busy ? 'animate-pulse' : ''}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
            isActive && !isBlocked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
      <span
        className={`text-[11px] font-semibold ${
          isBlocked
            ? 'text-danger'
            : isActive
              ? 'text-success'
              : 'text-text-secondary'
        }`}
      >
        {isBlocked ? 'Blocked' : isActive ? 'Active' : 'Inactive'}
      </span>
    </button>
  )
}
