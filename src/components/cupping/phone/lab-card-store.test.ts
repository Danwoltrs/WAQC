import { describe, expect, it, vi } from 'vitest'
import { buildLabCardStore, groupTables, openingLotId, tableLabel, toPhoneLot, withServerRow, type LabCardStoreDeps } from './lab-card-store'
import type { CuppingData } from '@/lib/cupping/lab-card'

describe('toPhoneLot', () => {
  it('names a lot by its own number, never the SAN', () => {
    const lot = toPhoneLot(
      { id: 'a', tracking_number: 'SAN-01234/26', sample_type: 'pss', exporter_sample_number: 'EXP-9' } as never,
      0,
      null,
    )
    expect(lot.title).toBe('EXP-9')
    expect(JSON.stringify(lot)).not.toContain('SAN-')
  })

  it('numbers lots in the order given', () => {
    expect(toPhoneLot({ id: 'a', sample_type: 'pss', exporter_sample_number: 'X' }, 2, null).number).toBe(3)
  })

  it('subtitle: the container for an SS, else the type, then the quality', () => {
    const ss = toPhoneLot(
      { id: 'a', sample_type: 'ss', ico_number: '002/1234/0001', container_nr: 'MSCU123' },
      0,
      'Brazil NY2',
    )
    expect(ss.subtitle).toBe('MSCU123 · Brazil NY2')
    const pss = toPhoneLot({ id: 'b', sample_type: 'pss', exporter_sample_number: 'X' }, 0, 'Brazil NY2')
    expect(pss.subtitle).toBe('PSS · Brazil NY2')
  })

  it('does not repeat the title in the subtitle', () => {
    const lot = toPhoneLot({ id: 'a', sample_type: 'ss', container_nr: 'MSCU123' }, 0, 'Brazil NY2')
    expect(lot.title).toBe('MSCU123')
    expect(lot.subtitle).toBe('SS · Brazil NY2')
  })
})

function deps(over: Partial<LabCardStoreDeps> = {}) {
  const card: CuppingData = {
    sample_id: 'a',
    attributes: [{ attribute: 'Body', value: null }, { attribute: 'Aroma', value: 6 }],
    defects: [],
  }
  const cuppingDataMap = new Map([['a', card]])
  const setCuppingDataMap = vi.fn()
  const setFlavorDescriptorMap = vi.fn()
  const setCuppingCommentsMap = vi.fn()
  const setValue = vi.fn()
  const d: LabCardStoreDeps = {
    cupperId: 'u1',
    samples: [{ id: 'a', sample_type: 'pss', exporter_sample_number: 'X' }],
    activeId: 'a',
    setActiveId: vi.fn(),
    emptyText: { title: 't', body: 'b' },
    cuppingDataMap,
    setCuppingDataMap,
    attributesMap: new Map(),
    availableDefectsMap: new Map(),
    defectConfigsMap: new Map(),
    cupsPerSampleMap: new Map(),
    clientQualityMap: new Map(),
    flavorDescriptorMap: new Map(),
    setFlavorDescriptorMap,
    cuppingCommentsMap: new Map(),
    setCuppingCommentsMap,
    sensory: { configMap: {}, valueMap: {}, setValue, payloadFor: () => undefined },
    status: () => 'pending',
    markServerRow: vi.fn(),
    reconciledLots: new Set(),
    commentsTouched: new Set(),
    ...over,
  }
  return { d, card, setCuppingDataMap, setFlavorDescriptorMap, setCuppingCommentsMap, setValue }
}

describe('buildLabCardStore', () => {
  it('takes the client quality name first, else the template name', () => {
    const base = { id: 'a', sample_type: 'pss', exporter_sample_number: 'X', quality_spec: { template: { name_en: 'Tmpl' } } }
    const a = deps({ samples: [base], clientQualityMap: new Map([['a', { custom_name: 'Dulce' }]]) })
    expect(buildLabCardStore(a.d).lots[0].subtitle).toBe('PSS · Dulce')
    const b = deps({ samples: [base] })
    expect(buildLabCardStore(b.d).lots[0].subtitle).toBe('PSS · Tmpl')
  })

  it('setAttribute updates the card the page renders', () => {
    const { d, card, setCuppingDataMap } = deps()
    buildLabCardStore(d).setAttribute('a', 'Body', 7)
    expect(card.attributes.find(x => x.attribute === 'Body')?.value).toBe(7)
    const next = setCuppingDataMap.mock.calls[0][0]
    expect(next).toBeInstanceOf(Map)
    expect(next).not.toBe(d.cuppingDataMap)
    expect(next.get('a').attributes.find((x: { attribute: string }) => x.attribute === 'Body').value).toBe(7)
  })

  it('restore applies a phone card, skipping attributes the quality no longer has', () => {
    const { d, card, setCuppingDataMap, setFlavorDescriptorMap, setCuppingCommentsMap, setValue } = deps()
    const sensory = { notes: ['x'] } as never
    buildLabCardStore(d).restore('a', {
      v: 1,
      attributes: { Body: 7, Gone: 5 },
      flavor_descriptor: 'Chocolate',
      defects: [{ name: 'Sour', intensity: 2, cups: [1] } as never],
      comments: 'nice',
      sensory,
      updated_at: 'now',
    })
    expect(setCuppingDataMap).toHaveBeenCalledTimes(1)
    expect(card.attributes.find(x => x.attribute === 'Body')?.value).toBe(7)
    expect(card.attributes.find(x => x.attribute === 'Gone')).toBeUndefined()
    expect(card.defects).toHaveLength(1)
    const flav = setFlavorDescriptorMap.mock.calls[0][0](new Map())
    expect(flav.get('a')).toBe('Chocolate')
    const com = setCuppingCommentsMap.mock.calls[0][0](new Map())
    expect(com.get('a')).toBe('nice')
    expect(setValue).toHaveBeenCalledWith('a', sensory)
  })

  it('restore leaves the comments alone when the card never touched them', () => {
    const { d, setCuppingCommentsMap } = deps()
    buildLabCardStore(d).restore('a', {
      v: 1, attributes: {}, flavor_descriptor: null, defects: [], comments: null, sensory: null, updated_at: 'now',
    })
    expect(setCuppingCommentsMap).not.toHaveBeenCalled()
  })

  it('sends the sensory answer as it stands while the lot\'s config has not loaded', () => {
    const value = { picks: [['Fruity', 'Berry']], profile_id: 'p1', profile_match: true }
    const payloadFor = vi.fn(() => undefined)
    const { d } = deps({ sensory: { configMap: {}, valueMap: { a: value }, setValue: vi.fn(), payloadFor } })
    expect(buildLabCardStore(d).sensoryPayload('a')).toEqual(value)
    const none = deps({ sensory: { configMap: {}, valueMap: { a: null }, setValue: vi.fn(), payloadFor } })
    expect(buildLabCardStore(none.d).sensoryPayload('a')).toBeUndefined()
  })

  it('asks the sensory card once the lot\'s config has loaded', () => {
    const value = { picks: [['Fruity', 'Berry']], profile_id: 'p1', profile_match: true }
    const payloadFor = vi.fn(() => undefined)
    const { d } = deps({
      sensory: { configMap: { a: { notesEnabled: false, profile: null } }, valueMap: { a: value }, setValue: vi.fn(), payloadFor },
    })
    expect(buildLabCardStore(d).sensoryPayload('a')).toBeUndefined()
    expect(payloadFor).toHaveBeenCalledWith('a')
  })

  it('markSaved tells the page the server has the lot; the reconciled set is the page\'s own', () => {
    const reconciledLots = new Set<string>(['a'])
    const { d } = deps({ reconciledLots })
    const store = buildLabCardStore(d)
    store.markSaved('a')
    expect(d.markServerRow).toHaveBeenCalledWith('a')
    expect(store.reconciledLots).toBe(reconciledLots)
  })

  it('offers the quality\'s defects in its order, with its settings', () => {
    const cfg = new Map([['Sour', { max_intensity: 5, increment: 1, taint_range: { min: 0, max: 2 } } as never]])
    const { d } = deps({
      availableDefectsMap: new Map([['a', ['Sour', 'Ferment']]]),
      defectConfigsMap: new Map([['a', cfg]]),
    })
    const offered = buildLabCardStore(d).offeredDefects('a')
    expect(offered.map(x => x.name)).toEqual(['Sour', 'Ferment'])
    expect(offered[0].max_intensity).toBe(5)
    expect(offered[1].max_intensity).toBe(10)
  })
})

describe('withServerRow', () => {
  const lots = [
    { id: 'a', has_user_score: false },
    { id: 'b', has_user_score: true },
  ]

  it('sets has_user_score on that lot only', () => {
    const next = withServerRow(lots, 'a')
    expect(next.map((l) => l.has_user_score)).toEqual([true, true])
    expect(next[1]).toBe(lots[1])
    expect(lots[0].has_user_score).toBe(false)
  })

  it('hands back the same list when nothing changes, so the page does not render again', () => {
    expect(withServerRow(lots, 'b')).toBe(lots)
    expect(withServerRow(lots, 'gone')).toBe(lots)
  })
})

const src = (id: string, card_table?: { id: string; date: string | null; number: number }) =>
  ({ id, sample_type: 'pss', exporter_sample_number: id, card_table }) as never

describe('card tables', () => {
  it('numbers a lot by its card table, else by its place in the list', () => {
    expect(toPhoneLot(src('a', { id: 'T', date: null, number: 5 }), 0, null)).toMatchObject({ number: 5, tableId: 'T' })
    expect(toPhoneLot(src('a'), 2, null)).toMatchObject({ number: 3, tableId: null })
  })
  it('labels a table by its date and lot count', () => {
    expect(tableLabel('2026-12-21T12:00:00Z', 4)).toBe('21 Dec · 4 lots')
    expect(tableLabel('2026-12-21T12:00:00Z', 1)).toBe('21 Dec · 1 lot')
    expect(tableLabel(null, 2)).toBe('Table · 2 lots')
  })
  it('labels a date-only session date by its own day, in any time zone', () => {
    expect(tableLabel('2026-12-21', 4)).toBe('21 Dec · 4 lots')
    expect(tableLabel('2026-01-01', 2)).toBe('1 Jan · 2 lots')
    expect(tableLabel('garbage', 1)).toBe('Table · 1 lot')
  })
  it('numbers table-less lots 1..k among themselves, whatever the tabled lots do', () => {
    const store = buildLabCardStore({
      samples: [src('x'), src('a', { id: 'T', date: null, number: 7 }), src('y')],
      clientQualityMap: new Map(),
    } as never)
    expect(store.lots.map((l) => [l.id, l.number])).toEqual([['a', 7], ['x', 1], ['y', 2]])
  })
  const a = src('a', { id: 'T1', date: '2026-12-01T12:00:00Z', number: 3 })
  const b = src('b', { id: 'T2', date: '2026-12-20T12:00:00Z', number: 1 })
  const c = src('c', { id: 'T1', date: '2026-12-01T12:00:00Z', number: 1 })
  const d = src('d')
  it('groups lots into tables, newest first, lots by number, table-less lots last', () => {
    expect(groupTables([a, b, c, d]).map((t) => [t.id, t.lotIds])).toEqual([
      ['T2', ['b']],
      ['T1', ['c', 'a']],
      [null, ['d']],
    ])
  })
  it('opens on the first lot of the newest table', () => {
    expect(openingLotId([a, b, c, d])).toBe('b')
    expect(openingLotId([])).toBeNull()
  })
})
