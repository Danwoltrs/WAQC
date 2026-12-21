import { describe, expect, it } from 'vitest'
import type { CupDefect } from '@/lib/calibration/types'
import type { CuppingDefect } from '@/lib/cupping/lab-card'
import { parseSavedDefects } from '@/lib/cupping/lab-card'
import type { TaintFaultDefect } from '@/types/taint-fault-configuration'
import {
  fromPhone,
  gridDefects,
  labIntensityChoices,
  oneIntensityPerDefect,
  phoneCupLayout,
  phoneDefectBuckets,
  splitForPhone,
  toCalibrationDefects,
} from './cup-marks'

const configs = new Map<string, TaintFaultDefect>([
  ['Phenol', { taint_range: { min: 0, max: 2 }, max_intensity: 5, increment: 0.5 } as TaintFaultDefect],
  ['Mold', { taint_range: null, max_intensity: 5, increment: 0.25 } as TaintFaultDefect],
])
const offered = toCalibrationDefects(['Phenol', 'Mold'], configs)

function entry(name: string, count: number, extra: Partial<CuppingDefect> = {}): CuppingDefect {
  return { id: `id-${name}-${count}`, name, cups_affected: count, intensity: 1, is_taint: true, ...extra }
}
const cupsOf = (marks: CupDefect[], name: string) => marks.filter((m) => m.defect === name).map((m) => m.cup)

describe('labIntensityChoices', () => {
  it('steps by the increment up to the maximum', () => {
    expect(labIntensityChoices({ increment: 0.25, max_intensity: 1 })).toEqual([0.25, 0.5, 0.75, 1])
  })
  it('defaults a missing increment to 0.5', () => {
    expect(labIntensityChoices({ max_intensity: 2 } as never)).toEqual([0.5, 1, 1.5, 2])
  })
  it('treats a zero increment as 1', () => {
    expect(labIntensityChoices({ increment: 0, max_intensity: 3 })).toEqual([1, 2, 3])
  })
  it('reaches 10 in quarter steps', () => {
    const v = labIntensityChoices({ increment: 0.25, max_intensity: 10 })
    expect(v).toHaveLength(40)
    expect(v[39]).toBe(10)
  })
})

describe('toCalibrationDefects', () => {
  it('maps the config fields', () => {
    expect(offered[0]).toEqual({ name: 'Phenol', max_intensity: 5, increment: 0.5, taint_range: { min: 0, max: 2 } })
    expect(offered[1]).toEqual({ name: 'Mold', max_intensity: 5, increment: 0.25, taint_range: null })
  })
  it('gives a name without a config the computer defaults', () => {
    expect(toCalibrationDefects(['Sour'], configs)[0]).toEqual({
      name: 'Sour',
      max_intensity: 10,
      increment: 0.5,
      taint_range: { min: 0, max: 3 },
    })
  })
  it('reads a config with no taint range as always a fault', () => {
    const bare = new Map([['Sour', { max_intensity: 3, increment: 0.5 } as TaintFaultDefect]])
    expect(toCalibrationDefects(['Sour'], bare)[0].taint_range).toBeNull()
    expect(fromPhone([{ cup: 1, defect: 'Sour', intensity: 1 }], [], bare)[0].is_taint).toBe(false)
  })
  it('drops repeated names and keeps the order', () => {
    expect(toCalibrationDefects(['Mold', 'Phenol', 'Mold'], configs).map((d) => d.name)).toEqual(['Mold', 'Phenol'])
  })
})

describe('splitForPhone', () => {
  it('restores saved cups that still match the count', () => {
    const r = splitForPhone([entry('Phenol', 2, { cups: [3, 7], intensity: 1.5 })], offered, 10)
    expect(r.marks).toEqual([
      { cup: 3, defect: 'Phenol', intensity: 1.5 },
      { cup: 7, defect: 'Phenol', intensity: 1.5 },
    ])
    expect(r.passThrough).toEqual([])
  })
  it('places an entry without cups on the lowest free cups', () => {
    const r = splitForPhone([entry('Phenol', 2, { cups: [1, 2] }), entry('Mold', 2)], offered, 10)
    expect(cupsOf(r.marks, 'Mold')).toEqual([3, 4])
  })
  it('ignores saved cups that no longer match the count', () => {
    const r = splitForPhone([entry('Phenol', 3, { cups: [1, 2] })], offered, 10)
    expect(cupsOf(r.marks, 'Phenol')).toEqual([1, 2, 3])
  })
  it('passes through a name saved more than once', () => {
    const a = entry('Phenol', 1)
    const b = entry('Phenol', 2)
    const r = splitForPhone([a, b], offered, 10)
    expect(r.marks).toEqual([])
    expect(r.passThrough).toEqual([a, b])
  })
  it("passes through a name not on the quality's list", () => {
    const e = entry('Sour', 2)
    const r = splitForPhone([e], offered, 10)
    expect(r.marks).toEqual([])
    expect(r.passThrough[0]).toBe(e)
  })
  it('passes through an entry with no cup count', () => {
    const e = parseSavedDefects({ taints: ['Phenol'] })[0]
    const r = splitForPhone([e], offered, 10)
    expect(r.marks).toEqual([])
    expect(r.passThrough[0]).toBe(e)
  })
  it('passes through a count larger than the lot', () => {
    const e = entry('Phenol', 12)
    const r = splitForPhone([e], offered, 10)
    expect(r.marks).toEqual([])
    expect(r.passThrough[0]).toBe(e)
  })
  it('passes through an entry that no longer fits the free cups', () => {
    const p = entry('Phenol', 6)
    const m = entry('Mold', 6)
    const r = splitForPhone([p, m], offered, 10)
    expect(cupsOf(r.marks, 'Phenol')).toEqual([1, 2, 3, 4, 5, 6])
    expect(cupsOf(r.marks, 'Mold')).toEqual([])
    expect(r.passThrough).toHaveLength(1)
    expect(r.passThrough[0]).toBe(m)
    expect(r.passThrough[0].cups_affected).toBe(6)
  })
  it('keeps pass-through entries as the very objects loaded', () => {
    const e = entry('Sour', 2)
    const r = splitForPhone([e, entry('Phenol', 1)], offered, 10)
    expect(r.passThrough[0]).toBe(e)
  })
})

describe('gridDefects', () => {
  it('hides names held by pass-through entries', () => {
    const r = splitForPhone([entry('Phenol', 1), entry('Phenol', 2)], offered, 10)
    expect(gridDefects(offered, r.passThrough).map((d) => d.name)).toEqual(['Mold'])
  })
})

describe('oneIntensityPerDefect', () => {
  it('spreads a changed intensity over the defect', () => {
    const prev: CupDefect[] = [
      { cup: 1, defect: 'Phenol', intensity: 1 },
      { cup: 2, defect: 'Phenol', intensity: 1 },
    ]
    const next = [prev[0], { cup: 2, defect: 'Phenol', intensity: 2 }]
    expect(oneIntensityPerDefect(prev, next).map((m) => m.intensity)).toEqual([2, 2])
  })
  it('gives a new cup intensity to every cup of the defect', () => {
    const prev: CupDefect[] = [{ cup: 1, defect: 'Phenol', intensity: 1 }]
    const next = [...prev, { cup: 3, defect: 'Phenol', intensity: 1.5 }]
    expect(oneIntensityPerDefect(prev, next).map((m) => m.intensity)).toEqual([1.5, 1.5])
  })
  it('leaves the rest as they were when a cup is cleared', () => {
    const prev: CupDefect[] = [
      { cup: 1, defect: 'Phenol', intensity: 1 },
      { cup: 2, defect: 'Phenol', intensity: 1 },
    ]
    const next = [prev[0]]
    expect(oneIntensityPerDefect(prev, next)).toEqual(next)
  })
})

describe('fromPhone', () => {
  it('writes one entry per defect with its cups and count', () => {
    const marks: CupDefect[] = [
      { cup: 5, defect: 'Phenol', intensity: 1.5 },
      { cup: 2, defect: 'Phenol', intensity: 1.5 },
    ]
    expect(fromPhone(marks, [], configs)).toEqual([
      { id: 'phone:Phenol', name: 'Phenol', cups_affected: 2, intensity: 1.5, is_taint: true, cups: [2, 5] },
    ])
  })
  it("classifies by the quality's taint range", () => {
    const out = fromPhone(
      [
        { cup: 1, defect: 'Phenol', intensity: 3 },
        { cup: 2, defect: 'Mold', intensity: 1 },
      ],
      [],
      configs,
    )
    expect(out.map((e) => e.is_taint)).toEqual([false, false])
  })
  it('appends pass-through entries untouched', () => {
    const p = entry('Sour', 2)
    const out = fromPhone([{ cup: 1, defect: 'Mold', intensity: 1 }], [p], configs)
    expect(out).toHaveLength(2)
    expect(out[1]).toBe(p)
  })
  it('round-trips', () => {
    const marks: CupDefect[] = [
      { cup: 1, defect: 'Phenol', intensity: 1.5 },
      { cup: 4, defect: 'Phenol', intensity: 1.5 },
      { cup: 6, defect: 'Mold', intensity: 2 },
    ]
    expect(splitForPhone(fromPhone(marks, [], configs), offered, 10).marks).toEqual(marks)
  })
})

describe('phoneDefectBuckets', () => {
  it('sends an untouched loaded entry exactly as stored', () => {
    const b = phoneDefectBuckets([entry('Phenol', 0, { saved: 'Phenol', is_taint: true })])
    expect(b.taints).toEqual(['Phenol'])
    expect(b.faults).toEqual([])
  })
  it('keeps a pass-through entry loaded from the faults bucket in the faults, through splitForPhone and fromPhone', () => {
    // Phenol at 1 sits in its taint range: re-classifying it would move it to the taints.
    const loaded = parseSavedDefects({
      taints: [],
      faults: [
        { name: 'Phenol', cups_affected: 1, intensity: 1 },
        { name: 'Phenol', cups_affected: 2, intensity: 1 },
      ],
    })
    const stored = loaded.map((d) => d.saved)
    expect(phoneDefectBuckets(loaded)).toEqual({ taints: [], faults: stored })

    const { marks, passThrough } = splitForPhone(loaded, offered, 10)
    expect(passThrough).toEqual(loaded)
    const after = fromPhone([...marks, { cup: 9, defect: 'Mold', intensity: 1 }], passThrough, configs)
    const buckets = phoneDefectBuckets(after)
    expect(buckets.taints).toEqual([])
    expect(buckets.faults).toEqual([
      { name: 'Mold', cups_affected: 1, intensity: 1, is_taint: false, cups: [9] },
      ...stored,
    ])
  })
  it('sends a phone entry with its cups', () => {
    const b = phoneDefectBuckets([
      { id: 'phone:Mold', name: 'Mold', cups_affected: 2, intensity: 1, is_taint: false, cups: [1, 2] },
    ])
    expect(b.faults[0]).toEqual({ name: 'Mold', cups_affected: 2, intensity: 1, is_taint: false, cups: [1, 2] })
    expect(b.faults[0]).not.toHaveProperty('id')
  })
})

describe('phoneCupLayout', () => {
  it('is a row up to 12 cups, two rows above', () => {
    expect(phoneCupLayout(10)).toBe('row')
    expect(phoneCupLayout(12)).toBe('row')
    expect(phoneCupLayout(13)).toBe('two_rows')
  })
})
