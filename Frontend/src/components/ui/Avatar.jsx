const colors = [
  '#6941D9', '#3B82F6', '#20B981', '#F59E0B', '#EF4444',
  '#8B5CF6', '#06B6D4', '#EC4899', '#14B8A6', '#F97316',
]

function hashColor(str = '') {
  let hash = 0
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash)
  return colors[Math.abs(hash) % colors.length]
}

export default function Avatar({ name = '', initials, size = 'md', className = '' }) {
  const label = initials || name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  const sizes = {
    sm: 'w-7 h-7 text-[10px]',
    md: 'w-8 h-8 text-[11px]',
    lg: 'w-10 h-10 text-[13px]',
    xl: 'w-14 h-14 text-[18px]',
  }

  return (
    <div
      className={`${sizes[size]} rounded-full flex items-center justify-center font-semibold text-white shrink-0 ${className}`}
      style={{ background: hashColor(name || initials) }}
    >
      {label}
    </div>
  )
}
