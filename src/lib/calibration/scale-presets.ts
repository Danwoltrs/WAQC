import type { ChosenScale } from './types'

/** A ready-made scale the setup offers, for the whole form or one attribute. */
export interface ScalePreset {
  id: string
  /** Short name on the chip. */
  name: string
  scale: ChosenScale
}

const numbers = (id: string, name: string, min: number, max: number, increment: number): ScalePreset => ({
  id,
  name,
  scale: { type: 'numeric', min, max, increment, exact: true },
})

/** Words lowest first, valued 1, 2, 3... as cleanScale stores them. */
const words = (id: string, name: string, labels: string[]): ScalePreset => ({
  id,
  name,
  scale: { type: 'wording', exact: true, options: labels.map((label, k) => ({ label, value: k + 1, display_order: k })) },
})

export const NUMBER_PRESETS: ScalePreset[] = [
  numbers('sca', 'SCA 6–10', 6, 10, 0.25),
  numbers('1-10', '1–10', 1, 10, 0.25),
  numbers('0-10', '0–10', 0, 10, 0.5),
  numbers('coe', 'COE 0–8', 0, 8, 0.5),
  numbers('1-7', '1–7', 1, 7, 0.25),
  numbers('1-5', '1–5', 1, 5, 0.25),
  numbers('1-5-whole', '1–5', 1, 5, 1),
]

export const WORD_PRESETS: ScalePreset[] = [
  words('poor-excellent', 'Poor to Excellent', ['Poor', 'Fair', 'Good', 'Very good', 'Excellent']),
  words('poor-outstanding', 'Poor to Outstanding', ['Poor', 'Below average', 'Fair', 'Good', 'Very good', 'Excellent', 'Outstanding']),
  words('intensity', 'Very low to Very high', ['Very low', 'Low', 'Medium', 'High', 'Very high']),
  words('bebida', 'Bebida', ['Rio', 'Rioy', 'Hard', 'Softish', 'Soft', 'Strictly Soft']),
]

export const SCALE_PRESETS: ScalePreset[] = [...NUMBER_PRESETS, ...WORD_PRESETS]
