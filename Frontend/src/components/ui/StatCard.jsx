import { TrendingUp, TrendingDown, Car, IndianRupee, Users, MapPin, Star } from 'lucide-react'

const iconMap = { Car, IndianRupee, Users, MapPin, Star }

export default function StatCard({ title, value, suffix, change, trend, icon, iconBg, iconColor, sparkline, sparkColor }) {
  const Icon = iconMap[icon] || Car

  const points = sparkline
    ? sparkline
        .map((v, i) => {
          const min = Math.min(...sparkline)
          const max = Math.max(...sparkline)
          const range = max - min || 1
          const x = (i / (sparkline.length - 1)) * 80
          const y = 28 - ((v - min) / range) * 24
          return `${x},${y}`
        })
        .join(' ')
    : null

  return (
    <div className="card p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between">
        <div
          className="w-9 h-9 rounded-full flex items-center justify-center"
          style={{ background: iconBg }}
        >
          <Icon size={16} style={{ color: iconColor }} />
        </div>
        {points && (
          <svg width="80" height="32" className="opacity-80">
            <polyline
              fill="none"
              stroke={sparkColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={points}
            />
          </svg>
        )}
      </div>
      <div>
        <p className="text-[12px] font-medium text-text-secondary mb-0.5">{title}</p>
        <div className="flex items-baseline gap-1.5">
          <span className="text-[22px] font-bold text-text tracking-tight">{value}</span>
          {suffix && <span className="text-[13px] text-text-secondary font-medium">{suffix}</span>}
        </div>
        {change && (
          <div className="flex items-center gap-1 mt-1">
            {trend === 'up' ? (
              <TrendingUp size={12} className="text-success" />
            ) : (
              <TrendingDown size={12} className="text-danger" />
            )}
            <span className={`text-[11px] font-medium ${trend === 'up' ? 'text-success' : 'text-danger'}`}>
              {change}
            </span>
            <span className="text-[11px] text-text-secondary">vs last period</span>
          </div>
        )}
      </div>
    </div>
  )
}
