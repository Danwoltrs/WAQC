import { StrictMode, useState } from 'react'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CuppingScoreBody } from '@/lib/cupping/lab-card'
import { readLocalCard, writeLocalCard, type LocalCard } from './local-card'
import {
  usePhoneAutosave,
  type AutosaveLot,
  type PhoneAutosaveConfig,
} from './use-phone-autosave'

interface LotState {
  score: number | null
  finished: boolean
}

/** The page's maps, mutated in place as the page does. */
let state: Record<string, LotState>

const bodyFor = (id: string): CuppingScoreBody | null =>
  state[id]
    ? {
        attributes: [{ attribute: 'Body', value: state[id].score }],
        flavor_descriptor: null,
        defects: { taints: [], faults: [] },
      }
    : null

const cardFor = (id: string): LocalCard | null =>
  state[id]
    ? {
        v: 1,
        attributes: { Body: state[id].score },
        flavor_descriptor: null,
        defects: [],
        comments: null,
        sensory: null,
        updated_at: '2026-12-21T10:00:00.000Z',
      }
    : null

const fetchMock = vi.fn()
const ok = () => ({ ok: true, status: 200, json: async () => ({}) }) as Response
const answer = (status: number, body: unknown) =>
  ({ ok: false, status, json: async () => body }) as Response

function deferred() {
  let resolve!: (res: Response) => void
  const promise = new Promise<Response>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

const lot = (id: string, over: Partial<AutosaveLot> = {}): AutosaveLot => ({
  id,
  hasServerRow: false,
  lock: null,
  ...over,
})

function setup(lots: AutosaveLot[], extra: Partial<PhoneAutosaveConfig> = {}) {
  const restore = vi.fn()
  const config: PhoneAutosaveConfig = {
    cupperId: 'me',
    lots,
    bodyFor,
    localCardFor: cardFor,
    finished: (id) => state[id]?.finished ?? false,
    restore,
    ...extra,
  }
  const hook = renderHook(() => usePhoneAutosave(config))
  return { ...hook, restore }
}

/** Advance the clock and settle every pending fetch, inside act. */
const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const init = (call: number) => fetchMock.mock.calls[call][1] as RequestInit
const sentBody = (call: number) => JSON.parse(String(init(call).body)) as CuppingScoreBody

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(ok())
  vi.stubGlobal('fetch', fetchMock)
  state = { a: { score: 7, finished: false }, b: { score: 6, finished: false } }
})

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(document, 'visibilityState')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('usePhoneAutosave', () => {
  it('keeps an unfinished card on the phone', async () => {
    const { result } = setup([lot('a')])
    act(() => result.current.changed('a'))
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readLocalCard('me', 'a')).toEqual(cardFor('a'))
    expect(result.current.stateOf('a')).toBe('local')
  })

  it('sends the card the moment it is finished, without waiting', async () => {
    const { result } = setup([lot('a')])
    act(() => result.current.changed('a'))
    expect(readLocalCard('me', 'a')).not.toBeNull()

    state.a = { score: 8, finished: true }
    act(() => result.current.changed('a'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, req] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/samples/a/cupping-score')
    expect(req.method).toBe('POST')
    expect(req.keepalive).toBe(false)
    expect(JSON.parse(String(req.body))).toEqual(bodyFor('a'))

    await flush()
    expect(readLocalCard('me', 'a')).toBeNull()
    expect(result.current.stateOf('a')).toBe('saved')
  })

  it('saves a lot with a server row 600 ms after the last change', async () => {
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    expect(result.current.stateOf('a')).toBe('saving')
    await flush(300)
    act(() => result.current.changed('a'))
    await flush(599)
    expect(fetchMock).not.toHaveBeenCalled()
    await flush(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.stateOf('a')).toBe('saved')
    expect(readLocalCard('me', 'a')).toBeNull()
  })

  it('reads the lot when the save goes out, not when it changed', async () => {
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    state.a.score = 9
    await flush(600)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody(0).attributes[0].value).toBe(9)
  })

  it('reads the edit the page committed, not the config the handler saw', async () => {
    const { result } = renderHook(() => {
      const [score, setScore] = useState(7)
      const autosave = usePhoneAutosave({
        cupperId: 'me',
        lots: [lot('a')],
        bodyFor: () => ({
          attributes: [{ attribute: 'Body', value: score }],
          flavor_descriptor: null,
          defects: { taints: [], faults: [] },
        }),
        localCardFor: cardFor,
        finished: () => score === 9,
        restore: () => {},
      })
      const edit = (next: number) => {
        setScore(next)
        autosave.changed('a')
      }
      return { edit }
    })
    act(() => result.current.edit(9))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody(0).attributes[0].value).toBe(9)
    await flush()
  })

  it('sends a finished card at once on leave', async () => {
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    expect(fetchMock).not.toHaveBeenCalled()
    act(() => result.current.leave('a'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await flush(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.stateOf('a')).toBe('saved')
  })

  it('leaves an unfinished card on the phone on leave', async () => {
    const { result } = setup([lot('a')])
    act(() => result.current.changed('a'))
    act(() => result.current.leave('a'))
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readLocalCard('me', 'a')).toEqual(cardFor('a'))
    expect(result.current.stateOf('a')).toBe('local')
  })

  it('one save in flight per lot; a change meanwhile goes after it with the newest state', async () => {
    const first = deferred()
    fetchMock.mockReturnValueOnce(first.promise)
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    await flush(600)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    state.a.score = 9
    act(() => result.current.changed('a'))
    await flush(600)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.stateOf('a')).toBe('saving')

    await act(async () => {
      first.resolve(ok())
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBody(1).attributes[0].value).toBe(9)
    expect(result.current.stateOf('a')).toBe('saved')
  })

  it('retries a failed save after 4 s', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    await flush(600)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.stateOf('a')).toBe('error')

    state.a.score = 9
    await flush(3999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await flush(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBody(1).attributes[0].value).toBe(9)
    expect(result.current.stateOf('a')).toBe('saved')
  })

  it('does not retry a refused save; the next change tries again', async () => {
    fetchMock.mockResolvedValueOnce(answer(400, { error: 'Bad body' }))
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    await flush(600)
    expect(result.current.stateOf('a')).toBe('error')
    await flush(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    act(() => result.current.changed('a'))
    await flush(600)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.current.stateOf('a')).toBe('saved')
  })

  it('a locked answer stops that lot', async () => {
    const message = 'Cupping scores are locked and cannot be edited. X'
    fetchMock.mockResolvedValueOnce(answer(423, { error: message }))
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    await flush(600)
    expect(result.current.stateOf('a')).toBe('locked')
    expect(result.current.lockMessage('a')).toBe(message)

    await flush(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    act(() => result.current.changed('a'))
    await flush(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.stateOf('a')).toBe('locked')
  })

  it('a lot locked on load never saves', async () => {
    state.a.finished = true
    const { result } = setup([lot('a', { lock: { locked: true, message: 'm' } })])
    expect(result.current.stateOf('a')).toBe('locked')
    expect(result.current.lockMessage('a')).toBe('m')

    act(() => result.current.changed('a'))
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readLocalCard('me', 'a')).toBeNull()
  })

  it('restores a card kept on the phone', async () => {
    const kept = cardFor('a')!
    writeLocalCard('me', 'a', kept)
    const { result, restore } = setup([lot('a'), lot('b')])
    expect(restore).toHaveBeenCalledTimes(1)
    expect(restore).toHaveBeenCalledWith('a', kept)
    expect(result.current.stateOf('a')).toBe('local')
    expect(result.current.stateOf('b')).toBe('idle')
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readLocalCard('me', 'a')).toEqual(kept)
  })

  it('sends a restored card that is already finished', async () => {
    state.a.finished = true
    const kept = cardFor('a')!
    writeLocalCard('me', 'a', kept)
    const { result, restore } = setup([lot('a')])
    expect(restore).toHaveBeenCalledWith('a', kept)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/samples/a/cupping-score')
    expect(sentBody(0)).toEqual(bodyFor('a'))
    await flush()
    expect(readLocalCard('me', 'a')).toBeNull()
    expect(result.current.stateOf('a')).toBe('saved')
  })

  it('drops a phone card once the lot has a server row', () => {
    writeLocalCard('me', 'a', cardFor('a')!)
    const { restore } = setup([lot('a', { hasServerRow: true })])
    expect(restore).not.toHaveBeenCalled()
    expect(readLocalCard('me', 'a')).toBeNull()
  })

  it('keeps saving to the server after a sent card is cleared', async () => {
    state.a.finished = true
    const { result } = setup([lot('a')])
    act(() => result.current.changed('a'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await flush()
    expect(result.current.stateOf('a')).toBe('saved')

    state.a = { score: null, finished: false }
    act(() => result.current.changed('a'))
    expect(readLocalCard('me', 'a')).toBeNull()
    await flush(599)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await flush(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBody(1).attributes[0].value).toBeNull()
    expect(readLocalCard('me', 'a')).toBeNull()
    expect(result.current.stateOf('a')).toBe('saved')
  })

  it('flushes with keepalive when the page hides', async () => {
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(init(0).keepalive).toBe(true)
    await flush(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('flushes with keepalive on pagehide', async () => {
    const { result } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(init(0).keepalive).toBe(true)
    await flush(10_000)
  })

  it('flushes on unmount', async () => {
    const { result, unmount } = setup([lot('a', { hasServerRow: true })])
    act(() => result.current.changed('a'))
    unmount()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(init(0).keepalive).toBe(true)
    await flush(10_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  // The restore is a React state update: the restored lot may only be read once
  // it has committed, or a finished card reads as unfinished (or, in StrictMode,
  // the card from before the restore overwrites the one kept on the phone).
  for (const strict of [false, true]) {
    it(`sends a restored finished card once, with the restored values, after the restore commits${strict ? ' (StrictMode)' : ''}`, async () => {
      writeLocalCard('me', 'a', { ...cardFor('a')!, attributes: { Body: 8 } })
      const { result } = renderHook(
        () => {
          const [score, setScore] = useState<number | null>(null)
          return usePhoneAutosave({
            cupperId: 'me',
            lots: [lot('a')],
            bodyFor: () => ({
              attributes: [{ attribute: 'Body', value: score }],
              flavor_descriptor: null,
              defects: { taints: [], faults: [] },
            }),
            localCardFor: () => ({ ...cardFor('a')!, attributes: { Body: score } }),
            finished: () => score !== null,
            restore: (_id, card) => setScore(card.attributes.Body ?? null),
          })
        },
        { wrapper: strict ? StrictMode : undefined },
      )
      await flush()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(sentBody(0).attributes[0].value).toBe(8)
      await flush(10_000)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(readLocalCard('me', 'a')).toBeNull()
      expect(result.current.stateOf('a')).toBe('saved')
    })
  }

  it('tells the page each time the server takes a lot, and not when it refuses', async () => {
    const onSaved = vi.fn()
    fetchMock.mockResolvedValueOnce(ok()).mockResolvedValueOnce(answer(400, { error: 'Bad body' })).mockResolvedValueOnce(ok())
    const { result } = setup([lot('a', { hasServerRow: true })], { onSaved })
    act(() => result.current.changed('a'))
    await flush(600)
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onSaved).toHaveBeenCalledWith('a')
    act(() => result.current.changed('a'))
    await flush(600)
    expect(onSaved).toHaveBeenCalledTimes(1)
    act(() => result.current.changed('a'))
    await flush(600)
    expect(onSaved).toHaveBeenCalledTimes(2)
  })

  it('tells the page when a keepalive save lands after the view has gone', async () => {
    const onSaved = vi.fn()
    const { result, unmount } = setup([lot('a', { hasServerRow: true })], { onSaved })
    act(() => result.current.changed('a'))
    unmount()
    await flush()
    expect(onSaved).toHaveBeenCalledWith('a')
  })

  it('restores a phone card once per page load, and marks the lot as weighed', async () => {
    writeLocalCard('me', 'a', cardFor('a')!)
    const reconciled = new Set<string>()
    const { restore } = setup([lot('a'), lot('b')], { reconciled })
    expect(restore).toHaveBeenCalledTimes(1)
    expect([...reconciled].sort()).toEqual(['a', 'b'])
    await flush()
  })

  it('a lot already weighed this page load keeps the page\'s values: no restore, no send, the card stays', async () => {
    state.a.finished = true
    const kept = cardFor('a')!
    writeLocalCard('me', 'a', kept)
    const { result, restore } = setup([lot('a'), lot('b')], { reconciled: new Set(['a', 'b']) })
    expect(restore).not.toHaveBeenCalled()
    expect(result.current.stateOf('a')).toBe('local')
    expect(result.current.stateOf('b')).toBe('idle')
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readLocalCard('me', 'a')).toEqual(kept)
  })

  it('a weighed lot the server has keeps its phone card untouched and shows no ring', () => {
    const kept = cardFor('a')!
    writeLocalCard('me', 'a', kept)
    const { result, restore } = setup([lot('a', { hasServerRow: true })], { reconciled: new Set(['a']) })
    expect(restore).not.toHaveBeenCalled()
    expect(result.current.stateOf('a')).toBe('idle')
    expect(readLocalCard('me', 'a')).toEqual(kept)
  })
})
