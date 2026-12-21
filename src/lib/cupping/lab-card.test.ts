import { describe, it, expect } from 'vitest'
import type { TaintFaultDefect } from '@/types/taint-fault-configuration'
import type { AttributeWithScale } from '@/types/cupping-templates'
import {
  parseSavedDefects,
  computerDefectBuckets,
  buildScoreBody,
  specHint,
  attributeOutOfSpec,
  isCardFinished,
  classifyDefectAsTaint,
  isFlavorAttribute,
  FLAVOR_DESCRIPTORS,
} from './lab-card'

describe('parseSavedDefects', () => {
  it('keeps each saved entry, its cups and its bucket', () => {
    const phenol = { id: 'x', name: 'Phenol', cups_affected: 2, intensity: 1.5, is_taint: true, cups: [3, 4] }
    const mold = { name: 'Mold', cups_affected: 1, intensity: 4, is_taint: false }
    const out = parseSavedDefects({ taints: [phenol], faults: [mold] })
    expect(out[0]).toMatchObject({ name: 'Phenol', cups_affected: 2, intensity: 1.5, is_taint: true, cups: [3, 4] })
    expect(out[0].saved).toBe(phenol)
    expect(out[1]).toMatchObject({ name: 'Mold', is_taint: false })
    expect(out[1].cups).toBeUndefined()
  })
  it('names a scanned bare-name entry', () => {
    expect(parseSavedDefects({ taints: ['Phenol'], faults: [] })[0])
      .toMatchObject({ name: 'Phenol', cups_affected: 0, intensity: 1, is_taint: true, saved: 'Phenol' })
  })
  it('ignores cups that are not distinct whole cup numbers', () => {
    expect(parseSavedDefects({ taints: [{ name: 'A', cups_affected: 3, intensity: 1, cups: [0, 'a', 2.5] }] })[0].cups).toBeUndefined()
    expect(parseSavedDefects({ taints: [{ name: 'A', cups_affected: 2, intensity: 1, cups: [2, 2] }] })[0].cups).toBeUndefined()
  })
  it('gives each entry its own id', () => {
    const out = parseSavedDefects({ taints: ['A', 'B'], faults: [] })
    expect(new Set(out.map((d) => d.id)).size).toBe(2)
  })
  it('reads nothing from a missing or malformed value', () => {
    expect(parseSavedDefects(null)).toEqual([])
    expect(parseSavedDefects({})).toEqual([])
    expect(parseSavedDefects({ taints: 'x' })).toEqual([])
  })
})

describe('computerDefectBuckets', () => {
  it("sends today's entries, split by kind, without the saved copy", () => {
    const [a, b] = parseSavedDefects({ taints: [{ name: 'A', cups_affected: 1, intensity: 1 }], faults: [{ name: 'B', cups_affected: 1, intensity: 5 }] })
    const out = computerDefectBuckets([a, b])
    expect(out.taints).toHaveLength(1)
    expect(out.faults).toHaveLength(1)
    expect(out.taints[0]).toMatchObject({ id: a.id, name: 'A' })
    expect('saved' in (out.taints[0] as object)).toBe(false)
  })
})

describe('buildScoreBody', () => {
  const defects = { taints: [], faults: [] }
  it("matches the computer's body", () => {
    const body = buildScoreBody({ attributes: [], flavorDescriptor: '', defects, comments: '' })
    expect(body).toEqual({ attributes: [], flavor_descriptor: null, defects, cupping_comments: null })
    const sensory = { picks: [], profile_id: null, profile_match: null }
    expect(buildScoreBody({ attributes: [], defects, comments: null, sensory }).sensory).toBe(sensory)
  })
  it('leaves comments out when none are given', () => {
    expect('cupping_comments' in buildScoreBody({ attributes: [], defects })).toBe(false)
  })
})

describe('specHint', () => {
  it('words a minimum and a range', () => {
    expect(specHint({ type: 'minimum', min_value: 80 })).toBe('Spec ≥80')
    expect(specHint({ type: 'range', min_value: 6, max_value: 8 })).toBe('Spec 6-8')
    expect(specHint(null)).toBeNull()
  })
})

describe('attributeOutOfSpec', () => {
  const attr = { attribute: 'Body', scale: { type: 'numeric', min: 0, max: 10, increment: 0.25 }, validation_rule: { type: 'minimum', min_value: 6 } } as AttributeWithScale
  it("mirrors the computer table's per-row check", () => {
    expect(attributeOutOfSpec(attr, 5.5)).toBe(true)
    expect(attributeOutOfSpec(attr, 6)).toBe(false)
    expect(attributeOutOfSpec(attr, null)).toBe(false)
    expect(attributeOutOfSpec({ ...attr, validation_rule: undefined }, 1)).toBe(false)
  })
})

describe('isCardFinished', () => {
  const a = (attribute: string) => ({ attribute, scale: { type: 'boolean' } }) as AttributeWithScale
  it('needs every attribute scored; a No counts', () => {
    expect(isCardFinished([a('X'), a('Y')], [{ attribute: 'X', value: 1 }, { attribute: 'Y', value: null }])).toBe(false)
    expect(isCardFinished([a('X'), a('Y')], [{ attribute: 'X', value: 1 }, { attribute: 'Y', value: 0 }])).toBe(true)
    expect(isCardFinished([], [])).toBe(false)
  })
})

describe('classifyDefectAsTaint', () => {
  it('honours the taint range; null is always a fault; no config uses ≤ 3', () => {
    const cfg = { taint_range: { min: 0, max: 2 } } as TaintFaultDefect
    expect(classifyDefectAsTaint(cfg, 2)).toBe(true)
    expect(classifyDefectAsTaint(cfg, 2.5)).toBe(false)
    expect(classifyDefectAsTaint({ ...cfg, taint_range: null }, 1)).toBe(false)
    expect(classifyDefectAsTaint(undefined, 3)).toBe(true)
  })
  it('reads a config with no taint range as always a fault, as null', () => {
    expect(classifyDefectAsTaint({ max_intensity: 3 } as TaintFaultDefect, 1)).toBe(false)
  })
})

describe('flavor helpers', () => {
  it('recognises the flavor attribute by name', () => {
    expect(isFlavorAttribute('Flavor')).toBe(true)
    expect(isFlavorAttribute('flavor/bebida')).toBe(true)
    expect(isFlavorAttribute('FLAVOR')).toBe(true)
    expect(isFlavorAttribute('Aftertaste')).toBe(false)
  })
  it('lists the descriptors', () => {
    expect([...FLAVOR_DESCRIPTORS]).toEqual(['Strong Rio', 'Rio', 'Rioy/Rio', 'Rioy', 'Hardish', 'Hard', 'Softish', 'Soft', 'S. Soft', 'Special'])
  })
})
