import { describe, expect, it } from 'vitest'
import { ssRow } from './__fixtures__/ss-row'
import {
  askSendLabel, askStuffingLabel, containerStepText, etdText, eventLine, finishedText, historyOf, legLine, menuActionsOf, requestLine,
  rowChangeError,
} from './drawer-text'
import type { EventLogItem } from './types'

describe('ask button labels', () => {
  it('stuffing: first ask, then again with the count, URGENT from the 3rd', () => {
    expect(askStuffingLabel(1)).toBe('Ask for stuffing date')
    expect(askStuffingLabel(2)).toBe('Ask again (2nd)')
    expect(askStuffingLabel(3)).toBe('Ask again (3rd, URGENT)')
    expect(askStuffingLabel(4)).toBe('Ask again (4th, URGENT)')
  })
  it('send the SS: the count from the 2nd, URGENT from the 3rd', () => {
    expect(askSendLabel(1)).toBe('Ask to send the SS')
    expect(askSendLabel(2)).toBe('Ask to send the SS (2nd)')
    expect(askSendLabel(3)).toBe('Ask to send the SS (3rd, URGENT)')
  })
})

describe('requestLine', () => {
  const sent = { kind: 'stuffing' as const, nth: 2, sentAt: '2026-12-17T12:40:00Z', sentByName: 'Anderson Silva', to: ['a@eisa.com.br', 'b@eisa.com.br'], viaPssEmail: false }
  it('names the count, the day, who sent it and to whom', () => {
    expect(requestLine(sent)).toBe('2nd stuffing request · 17/12 · Anderson Silva · to a@eisa.com.br, b@eisa.com.br')
  })
  it('names a send-the-SS request and leaves out what is unknown', () => {
    expect(requestLine({ ...sent, kind: 'send_ss', nth: 1, sentByName: null, to: [] })).toBe('1st send SS request · 17/12')
  })
  it('a line in the PSS approval email says so', () => {
    expect(requestLine({ ...sent, nth: 1, sentByName: null, viaPssEmail: true })).toBe('1st stuffing request · In the PSS approval email · 17/12')
  })
})

describe('row facts', () => {
  it('finishedText: null while open, red for a ship that sailed or an SS that never came', () => {
    expect(finishedText(ssRow())).toBeNull()
    expect(finishedText(ssRow({ finished: 'closed', closedReason: 'No SS needed' }))).toEqual({ text: 'Closed · No SS needed', alarm: false })
    expect(finishedText(ssRow({ finished: 'sailed_without_ss' }))).toEqual({ text: 'Sailed without SS', alarm: true })
    expect(finishedText(ssRow({ finished: 'no_ss_received' }))).toEqual({ text: 'No SS received', alarm: true })
    expect(finishedText(ssRow({ finished: 'received' }))).toEqual({ text: 'SS received', alarm: false })
    expect(finishedText(ssRow({ finished: 'leg_cancelled' }))).toEqual({ text: 'Leg cancelled on sys', alarm: false })
  })
  it('etdText, containerStepText and legLine', () => {
    expect(etdText(ssRow({ etd: '2027-01-03', etdActual: true }))).toBe('03/01 actual')
    expect(etdText(ssRow({ etd: null }))).toBe('—')
    expect(containerStepText(ssRow({ milestone: 'Empty container at shipper', milestoneAt: '2026-12-20T13:00:00Z' })))
      .toBe('Empty container at shipper since 20/12')
    expect(containerStepText(ssRow())).toBe('—')
    expect(legLine({ rowKey: 'k2', legIndex: 2, etd: '2027-01-20', vessel: 'MSC Ines' }, 3)).toBe('Leg 2/3 · MSC Ines · ETD 20/01')
    expect(legLine({ rowKey: 'k3', legIndex: 3, etd: null, vessel: null }, 3)).toBe('Leg 3/3 · vessel not set')
  })
})

describe('menuActionsOf', () => {
  it('an open row can be closed, and matched while an SS is missing', () => {
    expect(menuActionsOf(ssRow())).toEqual({ close: true, reopen: false, match: true })
    expect(menuActionsOf(ssRow({ ssReceived: 3, containersExpected: 3 }))).toEqual({ close: true, reopen: false, match: false })
  })
  it('reopen only a row closed by hand, sailed without SS or with no SS received', () => {
    for (const finished of ['closed', 'sailed_without_ss', 'no_ss_received'] as const) {
      expect(menuActionsOf(ssRow({ finished }))).toEqual({ close: false, reopen: true, match: false })
    }
    for (const finished of ['received', 'contract_cancelled', 'leg_cancelled'] as const) {
      expect(menuActionsOf(ssRow({ finished }))).toEqual({ close: false, reopen: false, match: false })
    }
  })
})

describe('rowChangeError', () => {
  it('says what went wrong for each answer of the row route', () => {
    expect(rowChangeError(409, { error: 'already_linked' })).toBe('Already linked')
    expect(rowChangeError(409, { error: 'not_an_ss' })).toBe('That sample is not a live SS.')
    expect(rowChangeError(409, { error: 'other_client' })).toBe('That SS is of another client.')
    expect(rowChangeError(404, { error: 'unknown_row' })).toBe('This row is no longer on the list.')
    expect(rowChangeError(403, { error: 'This laboratory can be viewed from here, not changed' }))
      .toBe('This laboratory can be viewed from here, not changed')
    expect(rowChangeError(400, { error: 'invalid_body' })).toBe('Could not save: check the fields.')
    expect(rowChangeError(500, null)).toBe('Could not save the change')
  })
})

describe('eventLine', () => {
  // 01:30 UTC on 20 Dec is still 19 Dec in Brazil.
  const by = { at: '2026-12-20T01:30:00Z', byName: 'Anderson Silva' }
  it('a stuffing date set: the date, its time and place when given, then the day and who', () => {
    expect(eventLine({ ...by, kind: 'stuffing_set', date: '2026-12-22', time: '14:00', place: 'Armazém Eisa, Guarujá' }))
      .toBe('Stuffing date set to 22/12 14:00 · Armazém Eisa, Guarujá · 19/12 · Anderson Silva')
    expect(eventLine({ ...by, kind: 'stuffing_set', date: '2026-12-22', time: null, place: null }))
      .toBe('Stuffing date set to 22/12 · 19/12 · Anderson Silva')
  })
  it('the next step: we collect, they send, or cleared', () => {
    expect(eventLine({ ...by, kind: 'next_set', next: 'collect' })).toBe('Next step: We collect · 19/12 · Anderson Silva')
    expect(eventLine({ ...by, kind: 'next_set', next: 'send' })).toBe('Next step: They send · 19/12 · Anderson Silva')
    expect(eventLine({ ...by, kind: 'next_set', next: null })).toBe('Next step cleared · 19/12 · Anderson Silva')
  })
  it('closed with its reason, reopened, and an SS matched without naming the SS', () => {
    expect(eventLine({ ...by, kind: 'closed', reason: 'No SS needed' })).toBe('Closed: No SS needed · 19/12 · Anderson Silva')
    expect(eventLine({ ...by, kind: 'closed', reason: null })).toBe('Closed · 19/12 · Anderson Silva')
    expect(eventLine({ ...by, kind: 'reopened' })).toBe('Reopened · 19/12 · Anderson Silva')
    expect(eventLine({ ...by, kind: 'ss_matched' })).toBe('SS matched · 19/12 · Anderson Silva')
  })
  it('leaves the name out when nobody is known', () => {
    expect(eventLine({ ...by, byName: null, kind: 'reopened' })).toBe('Reopened · 19/12')
    expect(eventLine({ ...by, byName: null, kind: 'stuffing_set', date: '2026-12-22', time: '08:00', place: null }))
      .toBe('Stuffing date set to 22/12 08:00 · 19/12')
  })
})

describe('historyOf', () => {
  it('merges the requests and the changes, newest first', () => {
    const closed: EventLogItem = { kind: 'closed', reason: 'No SS needed', at: '2026-12-19T12:00:00Z', byName: 'Anderson' }
    const set: EventLogItem = { kind: 'stuffing_set', date: '2026-12-22', time: null, place: null, at: '2026-12-15T12:00:00Z', byName: null }
    const row = ssRow({
      requests: [
        { kind: 'stuffing', nth: 3, sentAt: '2026-12-18T12:00:00Z', sentByName: null, to: [], viaPssEmail: false },
        { kind: 'stuffing', nth: 1, sentAt: '2026-12-10T12:00:00Z', sentByName: null, to: [], viaPssEmail: false },
      ],
      events: [closed, set],
    })
    expect(historyOf(row)).toEqual([
      { at: closed.at, text: 'Closed: No SS needed · 19/12 · Anderson', dot: 'plain' },
      { at: '2026-12-18T12:00:00Z', text: '3rd stuffing request · 18/12', dot: 'urgent' },
      { at: set.at, text: 'Stuffing date set to 22/12 · 15/12', dot: 'confirmed' },
      { at: '2026-12-10T12:00:00Z', text: '1st stuffing request · 10/12', dot: 'plain' },
    ])
  })
})
