import type { SessionStatus } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'

const LABEL: Record<SessionStatus, string> = { draft: 'Draft', open: 'Open', revealed: 'Revealed', closed: 'Closed' }
const STYLE: Record<SessionStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  open: 'bg-[var(--cal-ref)]/15 text-[var(--cal-ref)]',
  revealed: 'bg-[var(--cal-you)]/15 text-[var(--cal-you)]',
  closed: 'bg-muted text-foreground',
}

export function StatusBadge({ status }: { status: SessionStatus }) {
  return (
    <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold', STYLE[status])}>
      {status === 'open' && <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-current" />}
      {LABEL[status]}
    </span>
  )
}
