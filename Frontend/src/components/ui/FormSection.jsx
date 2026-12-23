const COLS = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4',
}

export default function FormSection({ title, description, aside, children, columns = 2 }) {
  const gridClass = COLS[columns] || COLS[2]

  return (
    <div className="card p-5">
      {(title || description || aside) && (
        <div className="mb-4 pb-3 border-b border-border">
          <div className="flex items-center gap-2.5 flex-wrap">
            {title && <h3 className="text-[15px] font-semibold text-text">{title}</h3>}
            {aside ? <div className="shrink-0">{aside}</div> : null}
          </div>
          {description && (
            <p className="text-[12px] text-text-secondary mt-0.5">{description}</p>
          )}
        </div>
      )}
      <div className={`grid ${gridClass} gap-4`}>{children}</div>
    </div>
  )
}
