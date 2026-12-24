import type { DecidedRow, TodayData } from '@/lib/dashboard/today'

/** What the main page counts as decided: today, or the last 7 or 30 days. */
export type DayView = 'today' | 'week' | 'month'

export const DAY_VIEWS: Record<DayView, { label: string; decidedTitle: string; tile: string; days: number }> = {
  today: { label: 'Today', decidedTitle: 'Decided today', tile: 'Decided today', days: 1 },
  week: { label: 'Week', decidedTitle: 'Decided in the last 7 days', tile: 'Decided in 7 days', days: 7 },
  month: { label: 'Month', decidedTitle: 'Decided in the last 30 days', tile: 'Decided in 30 days', days: 30 },
}

/** The lots decided on the days in view, newest first; null when they could not be read. */
export function decidedIn(view: DayView, data: TodayData): DecidedRow[] | null {
  if (view === 'today') return data.decidedToday.ok ? data.decidedToday.data : null
  if (!data.recent.ok) return null
  const { decided, week } = data.recent.data
  return view === 'month' ? decided : decided.filter((l) => l.day >= week.days[0].week)
}
