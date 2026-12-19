import { describe, expect, it } from 'vitest'
import { NODES } from '@/lib/cva/flavor-wheel-data'
import {
  adaptForm,
  addedDefectMax,
  applyScales,
  builtinForm,
  builtinForms,
  cleanChanges,
  cleanScale,
  cleanScales,
  computeTotal,
  defectKind,
  formFromQualityTemplate,
  intensityChoices,
  markKind,
  parseForm,
  presetTargets,
  sanitizeScore,
  scaleSummary,
  scalesNote,
  scaleValues,
  snapScore,
  totalRange,
} from './forms'
import { buildResults, mean, median, preferencePoints, sd } from './stats'
import { emptyGrading, isGraded, sanitizeGrading, screenAtOrAbove } from './grading'
import { bearerToken, hashToken, newSessionCode, newToken, normalizeCode } from './tokens'
import { FORM_TERMS, WHEEL_TERMS } from './i18n/terms'
import { UI } from './i18n/ui'
import { defectTerm, formTerm, t, wheelTerm } from './i18n'
import type { AttributeScaleType } from '@/types/attribute-scales'
import type { CalibrationForm, ScoreRow } from './types'
import { SCALE_PRESETS } from './scale-presets'

const sca = builtinForm('sca-standard')!

describe('forms', () => {
  it('offers every built-in form with a defect list', () => {
    const forms = builtinForms()
    expect(forms.length).toBeGreaterThan(3)
    for (const f of forms) {
      expect(f.attributes.length).toBeGreaterThan(0)
      expect(f.defects.length).toBeGreaterThan(0)
    }
    expect(builtinForm('brazil-traditional')!.defects.some((d) => d.name === 'Phenol (rio)')).toBe(true)
    expect(sca.defects.some((d) => d.name === 'Phenolic')).toBe(true)
  })

  it('reads a quality template the way the cupping page does, custom first', () => {
    const form = formFromQualityTemplate({
      id: 'q1',
      name: 'Dunkin spec',
      parameters: { cupping_attributes: [{ attribute: 'Body', scale: { type: 'numeric', min: 1, max: 5, increment: 1 } }] },
      custom_parameters: {
        cupping_attributes: [
          { attribute: 'Flavor', scale: { type: 'numeric', min: 1, max: 10, increment: 0.5 } },
          { attribute: 'Broken', scale: { type: 'nonsense' } },
        ],
        taint_fault_configuration: { defects: [{ name: 'Fermented', max_intensity: 5, increment: 0.5, taint_range: null, active: true }, { name: 'Off', active: false }] },
      },
    })!
    expect(form.attributes.map((a) => a.attribute)).toEqual(['Flavor'])
    expect(form.defects.map((d) => d.name)).toEqual(['Fermented'])
    expect(form.source).toBe('quality_template')
  })

  it('returns null for a template without attributes, and parses a stored form back', () => {
    expect(formFromQualityTemplate({ id: 'x', name: 'x', parameters: {} })).toBeNull()
    expect(parseForm(JSON.parse(JSON.stringify(sca)))).toEqual(sca)
    expect(parseForm({})).toBeNull()
  })

  it('totals only the attributes that count and knows the range', () => {
    const form: CalibrationForm = {
      ...sca,
      attributes: [
        { attribute: 'A', scale: { type: 'numeric', min: 6, max: 10, increment: 0.25 } },
        { attribute: 'B', scale: { type: 'wording', options: [{ label: 'Soft', value: 8, display_order: 0 }, { label: 'Rio', value: 2, display_order: 1 }] } },
        { attribute: 'Clean', scale: { type: 'boolean' } },
      ],
    }
    expect(totalRange(form)).toEqual({ min: 8, max: 18 })
    expect(computeTotal(form, {})).toBeNull()
    expect(computeTotal(form, { A: 7.5, B: 8, Clean: 10 })).toBe(15.5)
  })

  it('cleans a score: scale, cups, defects, wheel paths, notes', () => {
    const ok = sanitizeScore(sca, 5, {
      attributes: { Flavor: 8.25, Acidity: null, Unknown: 3 },
      cup_defects: [{ cup: 3, defect: 'Phenolic', intensity: 2 }, { cup: 3, defect: 'Earthy', intensity: 1 }, { cup: 1, defect: 'Earthy', intensity: 4 }],
      descriptors: [['Fruity', 'Berry', 'Blueberry'], ['Not', 'A', 'Path'], ['Sweet']],
      notes: '  bright  ',
      cooled_notes: '  sweeter, acidity softer ',
    })
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.value.cooled_notes).toBe('sweeter, acidity softer')
    expect(ok.value.attributes).toEqual({ Flavor: 8.25 })
    expect(ok.value.cup_defects).toEqual([{ cup: 1, defect: 'Earthy', intensity: 4 }, { cup: 3, defect: 'Phenolic', intensity: 2 }])
    expect(ok.value.descriptors).toEqual([['Fruity', 'Berry', 'Blueberry'], ['Sweet']])
    expect(ok.value.notes).toBe('bright')

    expect(sanitizeScore(sca, 5, { attributes: { Flavor: 8.3 } }).ok).toBe(false)
    expect(sanitizeScore(sca, 5, { cup_defects: [{ cup: 6, defect: 'Earthy', intensity: 1 }] }).ok).toBe(false)
    expect(sanitizeScore(sca, 5, { cup_defects: [{ cup: 1, defect: 'Nope', intensity: 1 }] }).ok).toBe(false)
    expect(sanitizeScore(sca, 5, { cup_defects: [{ cup: 1, defect: 'Earthy', intensity: 9 }] }).ok).toBe(false)
    expect(sanitizeScore(sca, 5, null).ok).toBe(false)
  })

  it('keeps a defect the cupper added, with the taint or fault they chose', () => {
    const r = sanitizeScore(sca, 5, {
      cup_defects: [
        { cup: 1, defect: '  Sour   onion ', intensity: 3, kind: 'taint' },
        { cup: 2, defect: 'earthy', intensity: 2, kind: 'taint' },
      ],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // A form defect typed in another case is that defect, its kind from the form
    expect(r.value.cup_defects).toEqual([{ cup: 1, defect: 'Sour onion', intensity: 3, kind: 'taint' }, { cup: 2, defect: 'Earthy', intensity: 2 }])
    expect(sanitizeScore(sca, 5, { cup_defects: [{ cup: 1, defect: 'Onion', intensity: 3 }] }).ok).toBe(false)
    expect(sanitizeScore(sca, 5, { cup_defects: [{ cup: 1, defect: 'Onion', intensity: 3, kind: 'bad' }] }).ok).toBe(false)
    expect(sanitizeScore(sca, 5, { cup_defects: [{ cup: 1, defect: 'Onion', intensity: addedDefectMax(sca.defects) + 1, kind: 'fault' }] }).ok).toBe(false)
    expect(markKind(undefined, { intensity: 9, kind: 'taint' })).toBe('taint')
    expect(markKind(undefined, { intensity: 1 })).toBe('fault')
    expect(addedDefectMax([])).toBe(10)
  })

  it('counts an added defect by the kind the cupper chose', () => {
    const form = builtinForm('simple-5-point')!
    const res = buildResults({
      form,
      cups: 3,
      samples: [{ id: 's1', position: 1 }],
      participants: [{ id: 'g1', company: null, is_host: false, preference_order: [] }, { id: 'g2', company: null, is_host: false, preference_order: [] }],
      scores: [
        { sample_id: 's1', participant_id: 'g1', total: null, attributes: {}, cup_defects: [{ cup: 1, defect: 'Onion', intensity: 8, kind: 'taint' }], descriptors: [], notes: null },
        { sample_id: 's1', participant_id: 'g2', total: null, attributes: {}, cup_defects: [{ cup: 1, defect: 'Onion', intensity: 2, kind: 'taint' }], descriptors: [], notes: null },
      ],
    })
    expect(res.samples[0].cups[0].defects[0]).toMatchObject({ defect: 'Onion', taint: 2, fault: 0 })
    expect(res.samples[0].defects[0].kind).toBe('taint')
  })

  it('lets a cupper score in quarter points, between words too', () => {
    const half: AttributeScaleType = { type: 'numeric', min: 1, max: 7, increment: 0.5 }
    expect(scaleValues(half)).toHaveLength(25)
    expect(scaleValues(half).slice(0, 3)).toEqual([1, 1.25, 1.5])
    const words: AttributeScaleType = { type: 'wording', options: [{ label: 'Rio', value: 5, display_order: 1 }, { label: 'Strictly Soft', value: 10, display_order: 0 }] }
    expect(scaleValues(words)).toEqual([5, 5.25, 5.5, 5.75, 6, 6.25, 6.5, 6.75, 7, 7.25, 7.5, 7.75, 8, 8.25, 8.5, 8.75, 9, 9.25, 9.5, 9.75, 10])
    const perCup: AttributeScaleType = { type: 'numeric', min: 0, max: 10, increment: 2 }
    expect(scaleValues(perCup)).toEqual([0, 2, 4, 6, 8, 10])
    expect(scaleValues({ type: 'boolean' })).toEqual([0, 10])

    expect(snapScore(half, 3.2)).toBe(3.25)
    expect(snapScore(half, 4.5)).toBe(4.5)
    expect(snapScore(half, 12)).toBe(7)
    expect(snapScore(half, 0)).toBe(1)
    expect(snapScore(perCup, 7.1)).toBe(8)

    const traditional = builtinForm('brazil-traditional')!
    const bebida = traditional.attributes.find((a) => a.scale.type === 'wording')!
    const numeric = traditional.attributes.find((a) => a.scale.type === 'numeric')!
    expect(sanitizeScore(traditional, 5, { attributes: { [bebida.attribute]: 7.75, [numeric.attribute]: 3.25 } }).ok).toBe(true)
    expect(sanitizeScore(traditional, 5, { attributes: { [numeric.attribute]: 3.3 } }).ok).toBe(false)
    expect(sanitizeScore(sca, 5, { attributes: { Sweetness: 9 } }).ok).toBe(false)
  })

  it('classifies taint and fault by the defect range', () => {
    const earthy = sca.defects.find((d) => d.name === 'Earthy')!
    const stinker = sca.defects.find((d) => d.name === 'Stinker')!
    expect(defectKind(earthy, 2)).toBe('taint')
    expect(defectKind(earthy, 3)).toBe('fault')
    expect(defectKind(stinker, 1)).toBe('fault')
    expect(intensityChoices(earthy)).toEqual([1, 2, 3, 4, 5])
  })

  it('cleans a scale set at setup', () => {
    const num = cleanScale({ type: 'numeric', min: 1, max: 7, increment: 0.5 })!
    expect(num).toEqual({ type: 'numeric', min: 1, max: 7, increment: 0.5, exact: true })
    expect(cleanScale({ type: 'numeric', min: 1, max: 5, increment: 1 })).toEqual({ type: 'numeric', min: 1, max: 5, increment: 1, exact: true })
    expect(cleanScale({ type: 'numeric', min: 7, max: 1, increment: 0.5 })).toBeNull()
    expect(cleanScale({ type: 'numeric', min: 1, max: 7, increment: 0.3 })).toBeNull()
    expect(cleanScale({ type: 'numeric', min: 1, max: 7.1, increment: 0.5 })).toBeNull()

    const w = cleanScale({ type: 'wording', options: ['Poor', ' ', 'poor', 'Good', 'Excellent'] })!
    expect(w.type === 'wording' && w.options.map((o) => [o.label, o.value])).toEqual([['Poor', 1], ['Good', 2], ['Excellent', 3]])
    expect(cleanScale({ type: 'wording', options: ['Only'] })).toBeNull()
    // A stored scale comes back as objects and keeps its order by value.
    expect(cleanScale(w)).toEqual(w)
    expect(scaleSummary(num)).toBe('1–7 in 0.5')
    expect(scaleSummary(cleanScale({ type: 'numeric', min: 1, max: 5, increment: 1 })!)).toBe('1–5 in whole points')
    expect(scaleSummary(w)).toBe('Poor to Excellent (3 words)')
    // The form's own half-point scale is scored in quarters, and says so.
    expect(scaleSummary({ type: 'numeric', min: 1, max: 7, increment: 0.5 })).toBe('1–7 in 0.25')

    // One per attribute, the last one wins; one bad scale refuses the lot.
    expect(cleanScales(null)).toEqual([])
    expect(cleanScales([{ attribute: 'Flavor', scale: num }, { attribute: 'Flavor', scale: w }])).toEqual([{ attribute: 'Flavor', scale: w }])
    expect(cleanScales([{ attribute: 'Flavor', scale: num }, { attribute: 'Body', scale: { type: 'numeric', min: 1, max: 7, increment: 0.3 } }])).toBeNull()
    expect(cleanScales('nope')).toBeNull()
    // Every ready-made scale is one the server takes as it is.
    for (const p of SCALE_PRESETS) expect(cleanScale(p.scale)).toEqual(p.scale)
  })

  it('applies the scales set at setup to their attributes', () => {
    const traditional = builtinForm('brazil-traditional')!
    const bebida = traditional.attributes.find((a) => a.scale.type === 'wording')!
    const num = cleanScale({ type: 'numeric', min: 1, max: 7, increment: 0.5 })!
    const targets = presetTargets(traditional, 'numeric')
    expect(targets).not.toContain(bebida.attribute)
    expect(presetTargets(traditional, 'wording')).toContain(bebida.attribute)

    const applied = applyScales(traditional, [...targets, 'Not on the form'].map((attribute) => ({ attribute, scale: num })))
    expect(applied.scales?.map((c) => c.attribute)).toEqual(targets)
    expect(applied.attributes.find((a) => a.attribute === bebida.attribute)!.scale).toEqual(bebida.scale)
    const first = applied.attributes.find((a) => a.attribute === targets[0])!
    // Exact: halves only, not quarter points.
    expect(scaleValues(first.scale)).toEqual([1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7])
    expect(sanitizeScore(applied, 5, { attributes: { [first.attribute]: 3.25 } }).ok).toBe(false)
    expect(sanitizeScore(applied, 5, { attributes: { [first.attribute]: 3.5 } }).ok).toBe(true)
    // Stored and read back, the scales survive.
    expect(parseForm(JSON.parse(JSON.stringify(applied)))!.scales).toEqual(applied.scales)
    expect(applyScales(traditional, []).scales).toBeNull()
    expect(scalesNote(applied)).toBe('on 1–7 in 0.5')

    // Each attribute its own: Flavor in whole points, Bebida in words.
    const words = cleanScale({ type: 'wording', options: ['Poor', 'Good', 'Excellent'] })!
    const whole = cleanScale({ type: 'numeric', min: 1, max: 5, increment: 1 })!
    const mixed = applyScales(traditional, [{ attribute: bebida.attribute, scale: words }, { attribute: 'Flavor', scale: whole }])
    // Words only, nothing in between.
    expect(scaleValues(mixed.attributes.find((a) => a.attribute === bebida.attribute)!.scale)).toEqual([1, 2, 3])
    expect(scaleValues(mixed.attributes.find((a) => a.attribute === 'Flavor')!.scale)).toEqual([1, 2, 3, 4, 5])
    expect(scalesNote(mixed)).toBe('on scales set for the session')

    // A session from before kept one scale for a list of attributes.
    const old = { ...JSON.parse(JSON.stringify(traditional)), main_scale: { scale: num, attributes: ['Flavor', 'Body'] } }
    expect(parseForm(old)!.scales).toEqual([{ attribute: 'Flavor', scale: num }, { attribute: 'Body', scale: num }])
  })
})

describe('attributes changed at setup', () => {
  it('leaves attributes out and adds new ones on their own scales', () => {
    const coe = builtinForm('coe-standard')!
    const half = cleanScale({ type: 'numeric', min: 0, max: 8, increment: 0.5 })!
    const words = cleanScale({ type: 'wording', options: ['Very low', 'Low', 'Medium', 'High', 'Very high'] })!
    const changes = cleanChanges({
      scales: [{ attribute: 'Acidity', scale: half }, { attribute: 'Body intensity', scale: words }],
      removed: ['Overall', ' overall ', 'Not on the form'],
      added: ['  Body   intensity '],
    })!
    expect(changes.removed).toEqual(['Overall', 'Not on the form'])
    expect(changes.added).toEqual(['Body intensity'])
    const f = adaptForm(coe, changes)!
    expect(f.attributes.map((a) => a.attribute)).toEqual(['Sweetness', 'Acidity', 'Mouthfeel', 'Flavor', 'Aftertaste', 'Balance', 'Body intensity'])
    expect(f.attributes.find((a) => a.attribute === 'Acidity')!.scale).toEqual(half)
    expect(f.attributes.find((a) => a.attribute === 'Body intensity')!.scale).toEqual(words)
    expect(f.removed).toEqual(['Overall'])
    expect(f.added).toEqual(['Body intensity'])
    expect(scalesNote(f)).toBe('adapted, on scales set for the session')
    // Scored on the new attribute's words; the left-out one is dropped from a save
    const ok = sanitizeScore(f, 5, { attributes: { 'Body intensity': 4, Overall: 6 } })
    expect(ok.ok && ok.value.attributes).toEqual({ 'Body intensity': 4 })
    expect(totalRange(f).max).toBe(6 * 8 + 5)
    // Stored and read back, the changes survive
    const back = parseForm(JSON.parse(JSON.stringify(f)))!
    expect([back.scales, back.removed, back.added]).toEqual([f.scales, f.removed, f.added])

    // An added attribute needs a scale, may not repeat one on the form, and something must be left to cup
    expect(adaptForm(coe, { scales: [], removed: [], added: ['Clarity'] })).toBeNull()
    expect(adaptForm(coe, { scales: [{ attribute: 'flavor', scale: half }], removed: [], added: ['flavor'] })).toBeNull()
    expect(adaptForm(coe, { scales: [], removed: coe.attributes.map((a) => a.attribute), added: [] })).toBeNull()
    expect(cleanChanges({ removed: 'Overall' })).toBeNull()
    expect(cleanChanges({})).toEqual({ scales: [], removed: [], added: [] })
  })
})

describe('stats', () => {
  it('computes the basics', () => {
    expect(mean([])).toBeNull()
    expect(mean([1, 2, 4])).toBe(2.33)
    expect(median([5, 1, 3, 2])).toBe(2.5)
    expect(sd([2])).toBeNull()
    expect(sd([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2.14)
  })

  it('gives Borda points and ignores unknown or repeated lots', () => {
    const p = preferencePoints(['a', 'b', 'c'], [['a', 'b'], ['b', 'a', 'c'], ['x', 'c', 'c']])
    expect(p.get('a')).toEqual({ points: 5, ranks: [1, 2], first_votes: 1 })
    expect(p.get('b')).toEqual({ points: 5, ranks: [2, 1], first_votes: 1 })
    expect(p.get('c')).toEqual({ points: 4, ranks: [3, 1], first_votes: 1 })
  })

  it('builds per-lot and per-cupper results', () => {
    const form = builtinForm('simple-5-point')!
    const row = (sample_id: string, participant_id: string, total: number | null, extra: Partial<ScoreRow> = {}): ScoreRow => ({
      sample_id, participant_id, total, attributes: total === null ? {} : { Aroma: 1 }, cup_defects: [], descriptors: [], notes: null, ...extra,
    })
    const res = buildResults({
      form,
      cups: 3,
      samples: [{ id: 's2', position: 2 }, { id: 's1', position: 1 }],
      participants: [
        { id: 'host', company: 'Wolthers', is_host: true, preference_order: ['s1', 's2'] },
        { id: 'g1', company: 'Dunkin', is_host: false, preference_order: ['s2'] },
        { id: 'g2', company: 'Dunkin', is_host: false, preference_order: [] },
      ],
      scores: [
        row('s1', 'host', 20, { attributes: { Aroma: 3, Acidity: 3 } }),
        row('s1', 'g1', 22, { attributes: { Aroma: 4, Acidity: 2 }, cup_defects: [{ cup: 2, defect: 'Earthy', intensity: 2 }], descriptors: [['Sweet', 'Brown Sugar', 'Honey']] }),
        row('s1', 'g2', 18, { attributes: { Aroma: 3, Acidity: 3 }, cup_defects: [{ cup: 2, defect: 'Earthy', intensity: 4 }], descriptors: [['Sweet', 'Brown Sugar', 'Honey'], ['Floral']] }),
        row('s2', 'g1', 15),
        row('s2', 'removed', 99),
      ],
    })
    expect(res.samples.map((s) => s.sample_id)).toEqual(['s1', 's2'])
    const s1 = res.samples[0]
    expect(s1).toMatchObject({ n: 3, mean: 20, median: 20, min: 18, max: 22, host_mean: 20, scored_by: 3 })
    expect(s1.cups[1]).toEqual({ cup: 2, flagged: 2, defects: [{ defect: 'Earthy', count: 2, intensities: [2, 4], by: ['g1', 'g2'], mean_intensity: 3, taint: 1, fault: 1 }] })
    // two cuppers on the same cup: one cup, two cuppers
    // one taint, one fault: a tie reads as a fault
    expect(s1.defects).toEqual([{ defect: 'Earthy', cups: 1, participants: 2, mean_intensity: 3, kind: 'fault' }])
    expect(s1.descriptors[0]).toEqual({ key: 'Sweet>Brown Sugar>Honey', path: ['Sweet', 'Brown Sugar', 'Honey'], count: 2, by: ['g1', 'g2'] })
    expect(s1.families).toEqual([{ family: 'Sweet', count: 2 }, { family: 'Floral', count: 1 }])
    expect(s1.by_company).toEqual([{ company: 'Dunkin', n: 2, mean: 20 }, { company: 'Wolthers', n: 1, mean: 20 }])
    expect(res.samples[1].n).toBe(1) // the removed participant's 99 is ignored

    // Attribute by attribute: a point high on Aroma and a point low on Acidity
    // put g1 a point from the table, though the two cancel out on average.
    const g1 = res.participants.find((p) => p.participant_id === 'g1')!
    expect(g1).toMatchObject({ scored: 2, mean_abs_dev: 1, bias: 0, host_abs_dev: 1, cups_flagged: 1 })
    expect(g1.attributes).toEqual([
      { attribute: 'Aroma', mean_abs_dev: 1, bias: 1 },
      { attribute: 'Acidity', mean_abs_dev: 1, bias: -1 },
    ])
    expect(res.participants.find((p) => p.participant_id === 'g2')!).toMatchObject({ mean_abs_dev: 0.5, bias: 0 })
    expect(res.participants.find((p) => p.participant_id === 'host')!.host_abs_dev).toBeNull()

    expect(res.voters).toBe(2)
    expect(res.ranking[0]).toMatchObject({ sample_id: 's2', points: 3, first_votes: 1 })
    expect(res.ranking[1]).toMatchObject({ sample_id: 's1', points: 2 })
  })
})

describe('grading', () => {
  it('keeps what is valid and works out the defect equivalents', () => {
    const g = sanitizeGrading(
      { moisture: '11.2', water_activity: 3, density: 680, screens: { '18': 40, '17': 35, '99': 5 }, defects: { 'Full Black': 2, 'Broken': 10, Bogus: 4 }, notes: ' ok ' },
      'Ana',
      new Date('2026-12-16T10:00:00Z'),
    )
    expect(g.moisture).toBe(11.2)
    expect(g.water_activity).toBeNull()
    expect(g.screens).toEqual({ '18': 40, '17': 35 })
    expect(g.defects).toEqual({ 'Full Black': 2, Broken: 10 })
    expect(g.primary).toBe(2)
    expect(g.secondary).toBe(2)
    expect(g.total).toBe(4)
    expect(g.notes).toBe('ok')
    expect(g.graded_by).toBe('Ana')
    expect(isGraded(g)).toBe(true)
    expect(isGraded(emptyGrading())).toBe(false)
    expect(screenAtOrAbove(g, '17')).toBe(75)
  })
})

describe('tokens', () => {
  it('mints unguessable codes and tokens', () => {
    const codes = new Set(Array.from({ length: 200 }, newSessionCode))
    expect(codes.size).toBe(200)
    for (const c of codes) expect(c).toMatch(/^[a-hjkmnp-z2-9]{10}$/)
    expect(normalizeCode(' AbCdEfGhJk ')).toBe('abcdefghjk')
    expect(normalizeCode('bad code!')).toBeNull()
    const tok = newToken()
    expect(bearerToken(`Bearer ${tok}`)).toBe(tok)
    expect(bearerToken('Basic abc')).toBeNull()
    expect(hashToken(tok)).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('i18n', () => {
  it('translates every flavour-wheel name into all three languages', () => {
    const missing = [...new Set(NODES.map((n) => n.name))].filter((name) => !WHEEL_TERMS[name])
    expect(missing).toEqual([])
    for (const tr of Object.values(WHEEL_TERMS)) for (const s of tr) expect(s.trim()).not.toBe('')
  })

  it('has every UI key in every language', () => {
    const keys = Object.keys(UI.en).sort()
    for (const loc of ['pt', 'zh', 'ja'] as const) expect(Object.keys(UI[loc]).sort()).toEqual(keys)
  })

  it('translates the built-in forms and defects, falling back to English', () => {
    const words = new Set<string>()
    for (const f of builtinForms()) {
      for (const a of f.attributes) {
        words.add(a.attribute.toLowerCase())
        if (a.scale.type === 'wording') for (const o of a.scale.options) words.add(o.label.toLowerCase())
      }
      for (const d of f.defects) expect(defectTerm('ja', d.name)).not.toBe(d.name)
    }
    expect([...words].filter((w) => !FORM_TERMS[w])).toEqual([])
    expect(formTerm('zh', 'Acidity')).toBe('酸质')
    expect(wheelTerm('ja', 'Blueberry')).toBe('ブルーベリー')
    expect(wheelTerm('pt', 'Unknown Term')).toBe('Unknown Term')
    // Portuguese keeps the English coffee terms
    expect(formTerm('pt', 'Strictly Soft')).toBe('Strictly Soft')
    expect(formTerm('pt', 'Acidity')).toBe('Acidity')
    expect(defectTerm('pt', 'Phenolic')).toBe('Phenolic')
    expect(wheelTerm('pt', 'Blueberry')).toBe('Blueberry')
    expect(t('pt', 'taint')).toBe('Taint')
    expect(t('pt', 'sample_n', { n: 3 })).toBe('Amostra 3')
  })
})

describe('cupRows', () => {
  it('lays the cups out as they stand on the table', async () => {
    const { cupRows } = await import('./cups')
    expect(cupRows(5, 'row')).toEqual([[1, 2, 3, 4, 5]])
    expect(cupRows(5, 'two_rows')).toEqual([[1, 2, 3], [4, 5]])
    expect(cupRows(1, 'two_rows')).toEqual([[1]])
    expect(cupRows(5, 'pyramid')).toEqual([[1, 2], [3, 4, 5]])
    expect(cupRows(6, 'pyramid')).toEqual([[1, 2, 3], [4, 5, 6]])
    expect(cupRows(1, 'pyramid')).toEqual([[1]])
    expect(cupRows(3, 'column')).toEqual([[1], [2], [3]])
    expect(cupRows(3, 'triangle')).toEqual([[1], [2, 3]])
    // a triangle stands on its widest row; only the top may be short
    expect(cupRows(10, 'triangle')).toEqual([[1], [2, 3], [4, 5, 6], [7, 8, 9, 10]])
    expect(cupRows(12, 'triangle')).toEqual([[1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11, 12]])
    expect(cupRows(11, 'triangle').map((row) => row.length)).toEqual([2, 4, 5])
    expect(cupRows(8, 'triangle').map((row) => row.length)).toEqual([1, 3, 4])
    for (let n = 2; n <= 12; n++) {
      const lengths = cupRows(n, 'triangle').map((row) => row.length)
      lengths.forEach((len, k) => {
        if (k === 1) expect(len, `${n}: ${lengths}`).toBeGreaterThan(lengths[0])
        if (k > 1) expect(len - lengths[k - 1], `${n}: ${lengths}`).toBe(1)
      })
    }
    for (const layout of ['row', 'two_rows', 'pyramid', 'column', 'triangle'] as const)
      for (let n = 1; n <= 12; n++) expect(cupRows(n, layout).flat()).toEqual(Array.from({ length: n }, (_, k) => k + 1))
  })
})

describe('cup map', () => {
  const cups = (n: number, marks: Record<number, [number, string]> = {}) =>
    Array.from({ length: n }, (_, k) => ({ cup: k + 1, flagged: marks[k + 1]?.[0] ?? 0, parts: marks[k + 1] ? [{ name: marks[k + 1][1], intensities: [3] }] : [] }))

  it('draws clean cups with no callouts', async () => {
    const { cupMapGeometry } = await import('./cup-map')
    const g = cupMapGeometry(cups(5), 'row')
    expect(g.cups.map((c) => c.cup)).toEqual([1, 2, 3, 4, 5])
    expect(g.callouts).toEqual([])
    expect(new Set(g.cups.map((c) => c.y)).size).toBe(1)
  })

  it('lays the labels side by side under a row, each under its own cup where there is room', async () => {
    const { cupMapGeometry } = await import('./cup-map')
    const g = cupMapGeometry(cups(10, { 1: [1, 'Moldy'], 4: [1, 'Musty'], 5: [1, 'Phenolic'] }), 'row')
    expect(g.callouts.map((c) => c.cup)).toEqual([1, 4, 5])
    const cupY = g.cups[0].y
    for (const c of g.callouts) {
      expect(c.above).toBe(false)
      expect(c.tier).toBe(0)
      expect(c.path.startsWith(`M${g.cups[c.cup - 1].x} ${cupY + g.r}`)).toBe(true)
      expect(c.dot[1]).toBeGreaterThan(cupY + g.r)
      expect(c.lines[0].y).toBeGreaterThan(c.dot[1])
      // the label stands centred under its dot: the "1×" column, then the word
      expect(c.prefix).toBeGreaterThan(c.dot[0] - c.width / 2)
      expect(c.lines[0].x).toBeGreaterThan(c.prefix)
      expect(c.dot[0] - c.width / 2).toBeGreaterThanOrEqual(0)
      expect(c.dot[0] + c.width / 2).toBeLessThanOrEqual(g.width)
      expect(c.lines[0].y).toBeLessThan(g.height)
    }
    // one band, in the cups' order, never touching
    expect(new Set(g.callouts.map((c) => c.lines[0].y)).size).toBe(1)
    for (let k = 1; k < g.callouts.length; k++) {
      const [a, b] = [g.callouts[k - 1], g.callouts[k]]
      expect(b.dot[0] - b.width / 2).toBeGreaterThan(a.dot[0] + a.width / 2)
    }
    // the lone label sits straight under its cup
    const lone = cupMapGeometry(cups(5, { 3: [2, 'Harsh'] }), 'row').callouts[0]
    expect(lone.dot[0]).toBe(cupMapGeometry(cups(5), 'row').cups[2].x)
    expect(lone.path).toMatch(/^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/)
  })

  it('packs crowded labels as near their cups as they fit', async () => {
    const { packLabels } = await import('./cup-map')
    expect(packLabels([10, 50], [10, 10], 0, 100, 4)).toEqual([10, 50])
    // two wanting the same spot share it, one each side
    expect(packLabels([50, 50], [10, 10], 0, 100, 4)).toEqual([43, 57])
    // held inside the room
    expect(packLabels([0, 2], [10, 10], 0, 100, 4)).toEqual([5, 19])
    expect(packLabels([100], [10], 0, 100, 4)).toEqual([95])
  })

  it('drops every other label to a second band when they would spread too far', async () => {
    const { cupMapGeometry } = await import('./cup-map')
    const long = 'Phenol (rio) fermented'
    const g = cupMapGeometry(cups(10, { 2: [1, long], 3: [1, long], 4: [1, long], 6: [1, long], 7: [1, long] }), 'row')
    expect(g.callouts.map((c) => c.tier)).toEqual([0, 1, 0, 1, 0])
    const near = g.callouts.filter((c) => c.tier === 0)
    const far = g.callouts.filter((c) => c.tier === 1)
    expect(Math.min(...far.map((c) => c.dot[1]))).toBeGreaterThan(Math.max(...near.map((c) => c.lines[c.lines.length - 1].y)))
    for (const band of [near, far])
      for (let k = 1; k < band.length; k++) expect(band[k].dot[0] - band[k].width / 2).toBeGreaterThan(band[k - 1].dot[0] + band[k - 1].width / 2)
  })

  it('sends the top row of two rows above and the bottom row below', async () => {
    const { cupMapGeometry } = await import('./cup-map')
    const g = cupMapGeometry(cups(6, { 1: [1, 'Woody'], 6: [2, 'Earthy'] }), 'two_rows')
    const byCup = new Map(g.callouts.map((c) => [c.cup, c] as const))
    expect(byCup.get(1)!.above).toBe(true)
    expect(byCup.get(6)!.above).toBe(false)
    const topCup = g.cups.find((c) => c.cup === 1)!
    expect(byCup.get(1)!.dot[1]).toBeLessThan(topCup.y)
    expect(byCup.get(1)!.lines[0].y).toBeLessThan(byCup.get(1)!.dot[1])
    expect(Math.min(...g.callouts.flatMap((c) => c.lines.map((l) => l.y)))).toBeGreaterThan(0)
  })

  it('never runs a line through another cup, nor two lines into each other', async () => {
    const { cupMapGeometry } = await import('./cup-map')
    // every point along a path: M, L and C only
    const trace = (d: string) => {
      const n = d.match(/-?\d+(?:\.\d+)?|[MLC]/g)!
      const pts: [number, number][] = []
      let at: [number, number] = [0, 0]
      for (let k = 0; k < n.length; ) {
        const op = n[k++]
        const num = () => Number(n[k++])
        if (op === 'M') pts.push((at = [num(), num()]))
        else if (op === 'L') {
          const to: [number, number] = [num(), num()]
          for (let t = 0.05; t <= 1; t += 0.05) pts.push([at[0] + (to[0] - at[0]) * t, at[1] + (to[1] - at[1]) * t])
          at = to
        } else {
          const [a, b, c] = [[num(), num()], [num(), num()], [num(), num()]]
          for (let t = 0.05; t <= 1.001; t += 0.05) {
            const u = 1 - t
            pts.push([0, 1].map((i) => u * u * u * at[i] + 3 * u * u * t * a[i] + 3 * u * t * t * b[i] + t * t * t * c[i]) as [number, number])
          }
          at = c as [number, number]
        }
      }
      return pts
    }
    for (const layout of ['row', 'two_rows', 'pyramid', 'triangle'] as const)
      for (const n of [3, 5, 6, 8, 10, 12])
        for (const every of [1, 2, 3]) {
          const marks = Object.fromEntries(Array.from({ length: n }, (_, k) => k + 1).filter((c) => c % every === 0 || c === n).map((c) => [c, [1, 'Moldy'] as [number, string]]))
          const g = cupMapGeometry(cups(n, marks), layout)
          const paths = g.callouts.map((c) => ({ c, pts: trace(c.path) }))
          const nearest = (pts: [number, number][], others: [number, number][]) =>
            Math.min(...pts.flatMap(([x, y]) => others.map(([ox, oy]) => Math.hypot(x - ox, y - oy))))
          for (const { c, pts } of paths) {
            const clear = nearest(pts, g.cups.filter((o) => o.cup !== c.cup).map((o) => [o.x, o.y]))
            expect(clear, `${layout} ${n}/${every}: cup ${c.cup}'s line through a cup`).toBeGreaterThan(g.r + 0.5)
            for (const { c: o, pts: other } of paths.filter((p) => p.c.cup > c.cup))
              expect(nearest(pts.slice(2), other.slice(2)), `${layout} ${n}/${every}: ${c.cup} meets ${o.cup}`).toBeGreaterThan(0.5)
          }
        }
  })

  it('draws an upright line sideways and names every word with each intensity', async () => {
    const { cupParts, cupMapGeometry, partsText } = await import('./cup-map')
    expect(new Set(cupMapGeometry(cups(4), 'column').cups.map((c) => c.y)).size).toBe(1)
    const name = (d: string) => d.toUpperCase()
    const parts = cupParts([{ defect: 'rio', intensities: [4, 5, 6] }, { defect: 'fermented', intensities: [3] }], name)
    expect(parts).toEqual([{ name: 'RIO', intensities: [4, 5, 6] }, { name: 'FERMENTED', intensities: [3] }])
    expect(partsText(parts)).toBe('3× RIO 4 5 6 · 1× FERMENTED 3')
    // one word per line, the words left-aligned after their counts; the band is as deep as its deepest label
    const g = cupMapGeometry([{ cup: 1, flagged: 4, parts }, { cup: 2, flagged: 1, parts: [{ name: 'HARSH', intensities: [2] }] }, { cup: 3, flagged: 0, parts: [] }], 'row')
    const [rio, harsh] = g.callouts
    expect(rio.label).toBe('3× RIO 4 5 6 · 1× FERMENTED 3')
    expect(rio.lines.map((l) => l.part.name)).toEqual(['RIO', 'FERMENTED'])
    expect(rio.lines[1].y).toBeGreaterThan(rio.lines[0].y)
    // the words start on one edge, after one column of counts
    expect(rio.lines[1].x).toBe(rio.lines[0].x)
    expect(rio.lines[0].x).toBeGreaterThan(rio.prefix)
    expect(rio.lines[0].y).toBe(harsh.lines[0].y)
    expect(harsh.lines[0].x).toBeGreaterThan(rio.lines[0].x)
    expect(g.height).toBeGreaterThan(rio.lines[1].y)

    // above the cups, the first word is on top and the last is nearest the cups
    const up = cupMapGeometry([{ cup: 1, flagged: 2, parts }, { cup: 2, flagged: 0, parts: [] }, { cup: 3, flagged: 0, parts: [] }], 'two_rows').callouts[0]
    expect(up.above).toBe(true)
    expect(up.lines[0].y).toBeLessThan(up.lines[1].y)
    expect(up.lines[1].y).toBeLessThan(up.dot[1])
  })

  it('puts who named a word under it, with each intensity, when the names are shown', async () => {
    const { cupParts, cupMapGeometry, cupperNames, partsText } = await import('./cup-map')
    const who = cupperNames([
      { id: 'a', name: 'Daniel Wolthers' },
      { id: 'b', name: 'Daniel Silva' },
      { id: 'c', name: 'Kevin' },
      { id: 'd', name: '' },
    ])!
    // first names, a last initial where two share one, nobody without a name
    expect([...who.entries()]).toEqual([['a', 'Daniel W.'], ['b', 'Daniel S.'], ['c', 'Kevin']])
    expect(cupperNames([{ id: 'x', name: '' }])).toBeUndefined()

    const defects = [{ defect: 'rio', intensities: [2, 4], by: ['c', 'a'] }, { defect: 'moldy', intensities: [3], by: ['d'] }]
    const named = cupParts(defects, (d) => d, who)
    expect(named[0].who).toEqual(['Kevin', 'Daniel W.'])
    expect(named[1].who).toEqual(['–'])
    // without the names nothing changes
    expect(cupParts(defects, (d) => d)[0]).toEqual({ name: 'rio', intensities: [2, 4] })
    expect(partsText(named)).toBe('2× rio (Kevin 2, Daniel W. 4) · 1× moldy (– 3)')

    const [c] = cupMapGeometry([{ cup: 1, flagged: 3, parts: named }, { cup: 2, flagged: 0, parts: [] }], 'row').callouts
    expect(c.who.map((l) => l.items)).toEqual([[{ name: 'Kevin', intensity: 2 }, { name: 'Daniel W.', intensity: 4 }], [{ name: '–', intensity: 3 }]])
    // each under its word, before the next word
    expect(c.who[0].x).toBe(c.lines[0].x)
    expect(c.who[0].y).toBeGreaterThan(c.lines[0].y)
    expect(c.lines[1].y).toBeGreaterThan(c.who[0].y)
    expect(c.who[1].y).toBeGreaterThan(c.lines[1].y)
  })
})

describe('calibration report', () => {
  it('orders notes guests first by company, the Wolthers reference last', async () => {
    const { noteOrder } = await import('./report')
    const notes = [
      { name: 'Ana', company: 'Wolthers & Associates', is_host: true },
      { name: 'Sarah', company: "Dunkin'", is_host: false },
      { name: 'Joost', company: 'Ahold Delhaize', is_host: false },
      { name: 'Mike', company: "Dunkin'", is_host: false },
    ]
    expect([...notes].sort(noteOrder).map((n) => n.name)).toEqual(['Joost', 'Mike', 'Sarah', 'Ana'])
  })

  it('gives guests a copy without cupper names, marking their own notes', async () => {
    const { forGuest } = await import('./report')
    const n = (participant_id: string, name: string, company: string | null, is_host = false) => ({ participant_id, name, company, is_host, text: `${name} wrote` })
    const report = {
      session: {} as never,
      companies: [],
      cuppers: 3,
      people: [
        { id: 'p1', name: 'Sarah', company: "Dunkin'", is_host: false },
        { id: 'p2', name: 'Joost', company: 'Ahold', is_host: false },
        { id: 'p3', name: 'Ana', company: 'Wolthers', is_host: true },
      ],
      lots: [{
        sample: {} as never,
        scored_by: 3,
        descriptors: [{ key: 'k', path: ['Sweet', 'Honey'], count: 2, by: ['p2', 'p3'], hosts: 1, me: false }],
        attributes: [{
          attribute: 'Body', scale: { type: 'numeric' as const, min: 6, max: 10, increment: 0.25 }, lo: 6, hi: 10, mean: 7.5, host: 8, me: null,
          values: [{ v: 7, who: 'cupper' as const, by: 'p2' }, { v: 8, who: 'host' as const, by: 'p3' }],
        }],
        defects: [],
        cups: [{ cup: 1, flagged: 0, defects: [] }],
        notes: [n('p1', 'Sarah', "Dunkin'"), n('p2', 'Joost', 'Ahold'), n('p3', 'Ana', 'Wolthers', true)],
        cooled: [n('p2', 'Joost', 'Ahold')],
      }],
      ranking: [],
      voters: 1,
      flights: [{ flight: 1, voters: 1 }],
      ranking_notes: [n('p2', 'Joost', 'Ahold')],
    }
    const guest = forGuest(report, 'p2')
    const notes = [...guest.lots[0].notes, ...guest.ranking_notes]
    expect(notes.every((x) => x.name === '')).toBe(true)
    expect(notes.filter((x) => x.is_me).map((x) => x.participant_id)).toEqual(['p2', 'p2'])
    expect(guest.lots[0].cooled).toEqual([expect.objectContaining({ name: '', is_me: true })])
    expect(guest.lots[0].notes.map((x) => x.company)).toEqual(["Dunkin'", 'Ahold', 'Wolthers'])
    expect(report.lots[0].notes[0].name).toBe('Sarah')
    expect(forGuest(report, null).lots[0].notes.some((x) => x.is_me)).toBe(false)
    expect(guest.lots[0].descriptors[0].me).toBe(true)
    expect(forGuest(report, 'p1').lots[0].descriptors[0].me).toBe(false)
    expect(guest.lots[0].attributes[0].me).toBe(7)
    expect(guest.lots[0].attributes[0].values.map((x) => x.who)).toEqual(['me', 'host'])
    expect(forGuest(report, 'p3').lots[0].attributes[0].me).toBe(null)
    expect(guest.people.every((p) => p.name === '')).toBe(true)
    expect(guest.people.filter((p) => p.is_me).map((p) => p.id)).toEqual(['p2'])
    // A table that agreed to share keeps every name.
    const shared = forGuest(report, 'p2', { names: true })
    expect(shared.people.map((p) => p.name)).toEqual(['Sarah', 'Joost', 'Ana'])
    expect(shared.lots[0].notes.map((x) => x.name)).toEqual(['Sarah', 'Joost', 'Ana'])
    expect(shared.lots[0].notes.find((x) => x.is_me)?.participant_id).toBe('p2')
  })

  it('keeps what changed as the cup cooled apart from the notes', async () => {
    const { buildReport } = await import('./report')
    const people = [
      { id: 'g1', display_name: 'Sarah', company_name: 'Dunkin', is_host: false, preference_order: [], preference_note: null },
      { id: 'g2', display_name: 'Joost', company_name: 'Ahold', is_host: false, preference_order: [], preference_note: null },
    ]
    const score = (participant_id: string, notes: string | null, cooled_notes: string | null): ScoreRow => ({
      sample_id: 's1', participant_id, total: null, attributes: {}, cup_defects: [], descriptors: [], notes, cooled_notes,
    })
    const scores = [score('g1', 'Bright, citric', 'Sweeter, acidity softer'), score('g2', null, ' Drier finish ')]
    const results = buildResults({ form: sca, cups: 3, samples: [{ id: 's1', position: 1 }], participants: people.map((p) => ({ id: p.id, company: p.company_name, is_host: p.is_host, preference_order: [] })), scores })
    const report = buildReport({
      session: { form: sca, cups_per_sample: 3 } as never,
      companies: [],
      samples: [{ id: 's1', position: 1 } as never],
      participants: people as never,
      scores,
      results,
    })
    const lot = report.lots[0]
    expect(lot.notes.map((n) => n.text)).toEqual(['Bright, citric'])
    expect(lot.cooled.map((n) => [n.name, n.text])).toEqual([['Joost', 'Drier finish'], ['Sarah', 'Sweeter, acidity softer']])
    // a cooling note alone still counts as having cupped the lot
    expect(lot.scored_by).toBe(2)
  })

  it('draws the attributes: one stacked dot per cupper on each scale, a radar of the averages', async () => {
    const { attributeRows, stackDots, stackLevels, scalePos, scaleWord, scaleEnds, radarPath, radarXY, canRadar, radarRows, valueRange, deviationStep, labelLines } = await import('./attributes')
    const form = {
      attributes: [
        { attribute: 'Acidity', scale: { type: 'numeric' as const, min: 6, max: 10, increment: 0.25 } },
        { attribute: 'Clean Cup', scale: { type: 'boolean' as const } },
        { attribute: 'Body', scale: { type: 'wording' as const, options: [{ label: 'Good', value: 3, display_order: 0 }, { label: 'Poor', value: 1, display_order: 2 }, { label: 'Fair', value: 2, display_order: 1 }] } },
        { attribute: 'Flavor', scale: { type: 'numeric' as const, min: 6, max: 10, increment: 0.25 } },
      ],
    }
    const stats = [
      { attribute: 'Acidity', mean: 7.5, host: 8, values: [{ by: 'c', v: 7.5 }, { by: 'me', v: 7.5 }, { by: 'h', v: 7.5 }, { by: 'd', v: 8 }] },
      { attribute: 'Body', mean: 2, host: null, values: [{ by: 'c', v: 2 }] },
      { attribute: 'Flavor', mean: 7, host: 7, values: [{ by: 'h', v: 7 }] },
    ]
    const rows = attributeRows(form, stats, new Set(['h']), 'me')
    // Yes/no attributes are not drawn.
    expect(rows.map((r) => r.attribute)).toEqual(['Acidity', 'Body', 'Flavor'])
    expect(rows[0]).toMatchObject({ lo: 6, hi: 10, mean: 7.5, host: 8, me: 7.5 })
    expect(rows[1]).toMatchObject({ lo: 1, hi: 3, me: null })
    // Equal values stack: the reference at the bottom, then you, then the table.
    const placed = stackDots(rows[0], 0.04)
    expect(placed.map((d) => [d.who, d.level])).toEqual([['host', 0], ['me', 1], ['cupper', 2], ['cupper', 0]])
    expect(placed[0].x).toBeCloseTo(0.375)
    // 8 sits 0.125 along from 7.5: a wider dot would collide and climb.
    expect(stackDots(rows[0], 0.2).at(-1)?.level).toBe(3)
    expect(stackLevels(rows, 0.04)).toBe(3)
    expect(scalePos(rows[0], 4)).toBe(0)
    expect(scalePos(rows[0], 12)).toBe(1)
    expect(scaleWord(rows[1].scale, 2.4)).toBe('Fair')
    expect(scaleWord(rows[0].scale, 7)).toBe(null)
    expect(scaleEnds(rows[1])).toEqual(['Poor', 'Good'])
    expect(scaleEnds(rows[0])).toEqual([6, 10])
    // First axis straight up, clockwise.
    const [x0, y0] = radarXY(0, 4, 1, 10, 50, 50)
    expect([Math.round(x0), Math.round(y0)]).toEqual([50, 40])
    const [x1, y1] = radarXY(1, 4, 1, 10, 50, 50)
    expect([Math.round(x1), Math.round(y1)]).toEqual([60, 50])
    expect(canRadar(rows)).toBe(true)
    expect(radarPath(rows, (r) => r.mean, 10, 50, 50)).toMatch(/^M50\.00 46\.25 L.* Z$/)
    // No reference on Body: no reference polygon.
    expect(radarPath(rows, (r) => r.host, 10, 50, 50)).toBe(null)
    expect(canRadar(rows.slice(0, 2))).toBe(false)
    // The radar keeps the form's main scale: the word scale drops out.
    expect(radarRows(rows).map((r) => r.attribute)).toEqual(['Acidity', 'Flavor'])
    expect(valueRange(rows[0])).toEqual([7.5, 8])
    expect(valueRange({ values: [] })).toBe(null)
    // The shared grid's tint: within a quarter point is plain, past half a point is deep.
    expect([7.25, 7.5, 7.75, 8.0, 8.25, 6.5].map((v) => deviationStep(v, 7.5))).toEqual([0, 0, 0, 1, 2, -2])
    expect(deviationStep(7.0, 7.5)).toBe(-1)
    expect(deviationStep(9, null)).toBe(0)
    // Averages and the reference read to the nearest quarter point; halves of a quarter go up.
    const { quarter } = await import('./stats')
    expect([8.97, 8.94, 8.88, 8.875, 9.13, 9.12, 9.125, 7.25, 84.37].map(quarter)).toEqual([9, 9, 9, 9, 9.25, 9, 9.25, 7.25, 84.25])
    expect(quarter(null)).toBe(null)
    const rounded = attributeRows(form, [{ attribute: 'Acidity', mean: 8.97, host: 9.13, values: [{ by: 'h', v: 9 }] }], new Set(['h']), null)[0]
    expect([rounded.mean, rounded.host]).toEqual([9, 9.25])
    // Axis and column names break after their slash, never mid-word.
    expect(labelLines('Fragrance/Aroma')).toEqual(['Fragrance/', 'Aroma'])
    expect(labelLines('Body')).toEqual(['Body'])
    expect(labelLines('アフターテイスト')).toEqual(['アフター', 'テイスト'])
    expect(labelLines('ボディ')).toEqual(['ボディ'])
    expect(labelLines('Rioy/Rio')).toEqual(['Rioy/Rio'])
  })

  it('lays out the green grading as bars: defects by beans, screens largest first', async () => {
    const { defectBars, screenBars, emptyGrading } = await import('./grading')
    const g = { ...emptyGrading(), defects: { Broken: 14, 'Full Black': 2, Shells: 0, 'Partial Sour': 2 }, screens: { '16': 21, '18': 22, below: 2, '17': 0 } }
    expect(defectBars(g)).toEqual([['Broken', 14], ['Full Black', 2], ['Partial Sour', 2]])
    expect(screenBars(g)).toEqual([['18', 22], ['16', 21], ['below', 2]])
  })

  it('draws one dot per cupper per flavor: reference first, then the reader, then the rest', async () => {
    const { agreementRows, dots, splitRows, wedgeCounts, wedgeDepth, mixWhite } = await import('./agreement')
    const { tallyByCupper } = await import('./stats')
    const choc = ['Nutty/Cocoa', 'Cocoa', 'Chocolate']
    const hazel = ['Nutty/Cocoa', 'Nutty', 'Hazelnut']
    const tally = tallyByCupper([
      { participant_id: 'a', descriptors: [choc, hazel] },
      { participant_id: 'b', descriptors: [choc, choc] },
      { participant_id: 'h', descriptors: [choc] },
    ])
    expect(tally.map((d) => [d.path[2], d.count])).toEqual([['Chocolate', 3], ['Hazelnut', 1]])

    const rows = agreementRows(tally, new Set(['h']), 'b')
    expect(rows[0]).toMatchObject({ count: 3, hosts: 1, me: true })
    expect(dots(rows[0], 5)).toEqual(['host', 'me', 'cupper', 'none', 'none'])
    expect(dots(rows[1], 5)).toEqual(['cupper', 'none', 'none', 'none', 'none'])
    expect(splitRows([1, 2, 3], 2)).toEqual({ shown: [1, 2], rest: [3] })

    // A family counts each cupper once, however many of its flavors they named.
    const wedges = wedgeCounts(tally)
    expect(wedges.get('Nutty/Cocoa')).toBe(3)
    expect(wedges.get('Nutty/Cocoa>Nutty')).toBe(1)
    expect(wedgeCounts([{ key: 'x', path: choc, count: 4 }, { key: 'y', path: hazel, count: 2 }]).get('Nutty/Cocoa')).toBe(6)

    expect(wedgeDepth(0, 8)).toBe(0)
    expect(wedgeDepth(1, 8)).toBeGreaterThan(0.5)
    expect(wedgeDepth(8, 8)).toBe(1)
    expect(mixWhite('#000000', 0.5)).toBe('#808080')
  })

  it('loads the Chinese and Japanese fonts only when the report needs them', async () => {
    const { reportFontFamily } = await import('@/components/pdf/calibration-report-fonts')
    expect(reportFontFamily('pt', 'Corpo cremoso, doçura de caramelo')).toEqual(['NotoSans'])
    expect(reportFontFamily('en', 'Chocolate')).toEqual(['NotoSans'])
    expect(reportFontFamily('zh', 'Chocolate')).toEqual(['NotoSans', 'NotoSansSC'])
    expect(reportFontFamily('ja', 'Chocolate')).toEqual(['NotoSans', 'NotoSansJP', 'NotoSansSC'])
    expect(reportFontFamily('en', '巧克力和坚果')).toEqual(['NotoSans', 'NotoSansSC'])
    expect(reportFontFamily('pt', 'ナッツとミルクチョコレート')).toEqual(['NotoSans', 'NotoSansJP', 'NotoSansSC'])
    expect(reportFontFamily('zh', 'ナッツ')).toEqual(['NotoSans', 'NotoSansSC'])
  })

  it('addresses a session by its title and date, the later of two twins by the start of its id', async () => {
    const { canonicalSlug, isSessionId, matchSlug, parseSessionSlug, sessionSlug, slugify } = await import('./slug')
    expect(slugify('Calibração Sul de Minas · Dezembro')).toBe('calibracao-sul-de-minas-dezembro')
    expect(slugify('x'.repeat(59) + ' y')).toBe('x'.repeat(59))

    const rich = { id: '7ab39daa-56d1-4b86-92e9-397b2f73787b', title: 'RICH', session_date: '2026-12-18' }
    const twin = { id: 'c0ffee00-0000-4000-8000-000000000001', title: 'Rich', session_date: '2026-12-18' }
    const other = { id: '11111111-2222-4333-8444-555555555555', title: 'RICH', session_date: '2026-12-19' }
    const cjk = { id: '22222222-2222-4222-8222-222222222222', title: '杯测', session_date: '2026-12-18' }
    expect(sessionSlug(rich)).toBe('rich-2026-12-18')
    expect(sessionSlug(cjk)).toBe('calibration-2026-12-18')
    expect(isSessionId(rich.id)).toBe(true)
    expect(isSessionId('rich-2026-12-18')).toBe(false)

    // Oldest first: RICH was made before its twin.
    const day = [rich, twin, cjk]
    expect(canonicalSlug(day, rich)).toBe('rich-2026-12-18')
    expect(canonicalSlug(day, twin)).toBe('rich-2026-12-18-c0ffee')
    expect(canonicalSlug([rich], rich)).toBe('rich-2026-12-18')
    expect(matchSlug(day, 'rich-2026-12-18')).toBe(rich)
    expect(matchSlug(day, 'RICH-2026-12-18')).toBe(rich)
    expect(matchSlug(day, 'rich-2026-12-18-c0ffee')).toBe(twin)
    expect(matchSlug(day, 'calibration-2026-12-18')).toBe(cjk)
    expect(matchSlug(day, 'rich-2026-12-18-abcdef')).toBeNull()
    expect(matchSlug([other], 'rich-2026-12-18')).toBeNull()
    expect(matchSlug(day, 'nonsense')).toBeNull()
    expect(parseSessionSlug('rich-2026-13-45')).toBeNull()
    expect(parseSessionSlug('rich-2026-02-30')).toBeNull()

    // A date inside the title stays part of the title.
    const dated = { id: '33333333-3333-4333-8333-333333333333', title: 'Lot 2025-01-01', session_date: '2026-12-18' }
    expect(parseSessionSlug(sessionSlug(dated))).toEqual({ base: 'lot-2025-01-01', date: '2026-12-18', short: null })
    expect(matchSlug([dated], sessionSlug(dated))).toBe(dated)
  })

  it('names the companies on the report in full, from the register', async () => {
    const { withFullNames } = await import('./table-companies')
    const listed = [
      { id: 'a', company_id: 'c1', name: 'RICH', role: 'other' as const, display_order: 0 },
      { id: 'b', company_id: null, name: 'Wolthers & Associates', role: 'other' as const, display_order: 1 },
      { id: 'c', company_id: 'c1', name: 'Rich Coffee', role: 'other' as const, display_order: 2 },
      { id: 'd', company_id: 'c2', name: 'Nordic', role: 'other' as const, display_order: 3 },
    ]
    const register = [{ id: 'c1', name: 'Rich  Coffee Comércio Ltda ' }, { id: 'c2', name: null }]
    expect(withFullNames(listed, register).map((c) => [c.id, c.name])).toEqual([
      ['a', 'Rich Coffee Comércio Ltda'],
      ['b', 'Wolthers & Associates'],
      ['d', 'Nordic'],
    ])
    expect(withFullNames(listed, []).map((c) => c.name)).toEqual(['RICH', 'Wolthers & Associates', 'Rich Coffee', 'Nordic'])
  })
})

