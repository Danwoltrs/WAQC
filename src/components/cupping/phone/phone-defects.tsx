'use client'

import { CupDrawer } from '@/components/calibration/guest/cup-drawer'
import { CupDots, CupGrid } from '@/components/calibration/guest/cup-grid'
import { useI18n } from '@/components/calibration/i18n-context'
import type { CalibrationDefect } from '@/lib/calibration/types'
import type { CuppingDefect } from '@/lib/cupping/lab-card'
import type { TaintFaultDefect } from '@/types/taint-fault-configuration'
import {
  fromPhone,
  gridDefects,
  labIntensityChoices,
  oneIntensityPerDefect,
  phoneCupLayout,
  splitForPhone,
} from './cup-marks'

export interface PhoneDefectsProps {
  cups: number
  /** The quality's defect list, as the cup panel takes it. */
  offered: CalibrationDefect[]
  configs: Map<string, TaintFaultDefect>
  /** The lot's card entries, as the computer keeps them. */
  defects: CuppingDefect[]
  disabled: boolean
  onChange: (next: CuppingDefect[]) => void
}

/**
 * The lot's cup defects in calibration's drawer pinned to the bottom: the
 * entries the phone can show on cups become marks, the rest pass through
 * untouched and are listed for the computer. No free-typed defect: the lab
 * offers only the quality's list, and never a name a pass-through entry holds.
 */
export function PhoneDefects({ cups, offered, configs, defects, disabled, onChange }: PhoneDefectsProps) {
  const i = useI18n()
  const { marks, passThrough } = splitForPhone(defects, offered, cups)
  const grid = gridDefects(offered, passThrough)
  if (!grid.length && !marks.length && !passThrough.length) return null

  return (
    <CupDrawer label={i.t('defects')} summary={<CupDots cups={cups} defects={offered} value={marks} />}>
      <CupGrid
        cups={cups}
        layout={phoneCupLayout(cups)}
        defects={grid}
        value={marks}
        allowAdd={false}
        intensityOptions={labIntensityChoices}
        disabled={disabled}
        onChange={(next) => onChange(fromPhone(oneIntensityPerDefect(marks, next), passThrough, configs))}
      />
      {passThrough.length > 0 && (
        <ul className="mt-3 space-y-1 text-[12px] text-muted-foreground">
          {passThrough.map((d, k) => (
            <li key={`${k}:${d.id}`}>{`Also on this card: ${d.name || 'Unnamed defect'} — edit on the computer`}</li>
          ))}
        </ul>
      )}
    </CupDrawer>
  )
}
