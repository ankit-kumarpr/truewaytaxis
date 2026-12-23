import { ChevronDown } from 'lucide-react'

export default function FilterDropdown({
  label,
  value,
  onChange,
  options,
  className = '',
  disabled = false,
}) {
  return (
    <div className={`relative ${className}`}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="form-input appearance-none pr-8 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        aria-label={label}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary pointer-events-none" />
    </div>
  )
}
