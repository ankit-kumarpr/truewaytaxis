import { Inbox } from 'lucide-react'

export default function EmptyState({
  icon: Icon = Inbox,
  title = 'No data found',
  description = 'Try adjusting your search or filters.',
  action,
}) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-4 text-center">
      <div className="w-12 h-12 rounded-full bg-bg flex items-center justify-center mb-3">
        <Icon size={22} className="text-text-secondary" />
      </div>
      <h3 className="text-[14px] font-semibold text-text mb-1">{title}</h3>
      <p className="text-[12px] text-text-secondary max-w-xs mb-4">{description}</p>
      {action}
    </div>
  )
}
