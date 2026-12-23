export default function PageHeader({ title, subtitle, actions, emoji }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
      <div>
        <h1 className="text-[22px] font-semibold text-text tracking-tight">
          {title}
          {emoji && <span className="ml-1.5">{emoji}</span>}
        </h1>
        {subtitle && <p className="text-[13px] text-text-secondary mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  )
}
