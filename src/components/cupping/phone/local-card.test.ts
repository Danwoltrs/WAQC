import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  localCardKey,
  readLocalCard,
  removeLocalCard,
  writeLocalCard,
  type LocalCard,
} from './local-card'

const card: LocalCard = {
  v: 1,
  attributes: { Body: 7.5, Acidity: null },
  flavor_descriptor: 'Chocolate',
  defects: [{ id: 'd1', name: 'Phenol', cups_affected: 1, intensity: 2, is_taint: true, cups: [3] }],
  comments: null,
  sensory: { picks: [['Fruity', 'Berry']], profile_id: null, profile_match: null },
  updated_at: '2026-12-21T10:00:00.000Z',
}

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('local card', () => {
  it('a card round-trips', () => {
    writeLocalCard('me', 'a', card)
    expect(readLocalCard('me', 'a')).toEqual(card)
    removeLocalCard('me', 'a')
    expect(readLocalCard('me', 'a')).toBeNull()
  })

  it('the key is waqc:cupping-phone:me:a', () => {
    expect(localCardKey('me', 'a')).toBe('waqc:cupping-phone:me:a')
  })

  it('an unparsable value reads null', () => {
    localStorage.setItem(localCardKey('me', 'a'), '{not json')
    expect(readLocalCard('me', 'a')).toBeNull()
  })

  it('v: 2 reads null', () => {
    localStorage.setItem(localCardKey('me', 'a'), JSON.stringify({ ...card, v: 2 }))
    expect(readLocalCard('me', 'a')).toBeNull()
  })

  it("writeLocalCard doesn't throw when localStorage.setItem throws", () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => writeLocalCard('me', 'a', card)).not.toThrow()
  })
})
