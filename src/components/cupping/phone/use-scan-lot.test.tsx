import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PhoneLotSource } from './lab-card-store'
import { useScanLot } from './use-scan-lot'

let search = ''
const replace = vi.fn()
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace }),
}))

const LOT = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b'
const OTHER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const lot = (id: string, card_table?: PhoneLotSource['card_table']): PhoneLotSource => ({ id, sample_type: 'pss', card_table })
const table = (number: number, date = '2026-12-20') => ({ id: 't1', date, number })

const find = vi.fn<(id: string) => Promise<string | null>>()

type Props = { samples: PhoneLotSource[]; loading: boolean; phone: boolean; failed?: boolean }

function setup(initial: Props) {
  const setActiveId = vi.fn()
  const onMissing = vi.fn()
  const hook = renderHook((p: Props) => useScanLot({ ...p, setActiveId, onMissing, findCvaSession: find }), { initialProps: initial })
  return { ...hook, setActiveId, onMissing }
}

beforeEach(() => {
  search = ''
  replace.mockClear()
  find.mockReset()
  find.mockResolvedValue(null)
})
afterEach(cleanup)

describe('useScanLot', () => {
  it('selects the scanned lot once the queue has loaded, and clears the link', () => {
    search = `lot=${LOT}`
    const samples = [lot(OTHER), lot(LOT)]
    const { rerender, setActiveId, onMissing } = setup({ samples: [], loading: true, phone: false })
    expect(setActiveId).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    rerender({ samples, loading: false, phone: false })
    expect(setActiveId).toHaveBeenCalledWith(LOT)
    expect(onMissing).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('/cupping')
  })

  it('matches an uppercase link and selects the stored id', () => {
    search = `lot=${LOT.toUpperCase()}`
    const { setActiveId, onMissing } = setup({ samples: [lot(LOT)], loading: false, phone: false })
    expect(setActiveId).toHaveBeenCalledWith(LOT)
    expect(onMissing).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('/cupping')
  })

  it('says so when the scanned lot is not in the queue', async () => {
    search = `lot=${LOT}`
    const { setActiveId, onMissing } = setup({ samples: [lot(OTHER)], loading: false, phone: true })
    await waitFor(() => expect(onMissing).toHaveBeenCalledTimes(1))
    expect(setActiveId).not.toHaveBeenCalledWith(LOT)
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/cupping'))
  })

  it('opens the newest table on the phone when the scanned lot is not in the queue', async () => {
    search = `lot=${LOT}`
    const { setActiveId, onMissing } = setup({ samples: [lot(OTHER, table(1))], loading: false, phone: true })
    await waitFor(() => expect(onMissing).toHaveBeenCalledTimes(1))
    expect(setActiveId).toHaveBeenCalledWith(OTHER)
  })

  it('opens the newest table on the phone when the lot param is invalid', () => {
    search = 'lot=nope'
    const { setActiveId, onMissing } = setup({ samples: [lot(OTHER, table(1))], loading: false, phone: true })
    expect(onMissing).not.toHaveBeenCalled()
    expect(setActiveId).toHaveBeenCalledWith(OTHER)
  })

  it('does not call a lot missing when the queue failed to load, and still clears the link', () => {
    search = `lot=${LOT}`
    const { setActiveId, onMissing } = setup({ samples: [], loading: false, phone: true, failed: true })
    expect(onMissing).not.toHaveBeenCalled()
    expect(setActiveId).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('/cupping')
  })

  it('ignores a lot param that is not a uuid, and clears it', () => {
    search = 'lot=nope'
    const { setActiveId, onMissing } = setup({ samples: [lot(OTHER)], loading: false, phone: false })
    expect(setActiveId).not.toHaveBeenCalled()
    expect(onMissing).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('/cupping')
  })

  it('opens the newest table on the phone when nothing was scanned', () => {
    const samples = [lot(OTHER, { id: 'old', date: '2026-12-01', number: 1 }), lot(LOT, table(1))]
    const { setActiveId } = setup({ samples, loading: false, phone: true })
    expect(setActiveId).toHaveBeenCalledWith(LOT)
    expect(replace).not.toHaveBeenCalled()
  })

  it('leaves the selection alone on the computer when nothing was scanned', () => {
    const { setActiveId } = setup({ samples: [lot(LOT, table(1))], loading: false, phone: false })
    expect(setActiveId).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })

  it('acts once: a later reload of the queue does not move the cupper', () => {
    const { rerender, setActiveId } = setup({ samples: [lot(LOT, table(1))], loading: false, phone: true })
    expect(setActiveId).toHaveBeenCalledTimes(1)
    rerender({ samples: [lot(LOT, table(1))], loading: true, phone: true })
    rerender({ samples: [lot(OTHER, table(2))], loading: false, phone: true })
    expect(setActiveId).toHaveBeenCalledTimes(1)
  })

  describe('specialty lots', () => {
    beforeEach(() => {
      search = `lot=${LOT}`
    })

    it('forwards a lot that is not in the queue to its specialty list', async () => {
      find.mockResolvedValue('sess-1')
      const { onMissing } = setup({ samples: [lot(OTHER)], loading: false, phone: false })
      await waitFor(() => expect(replace).toHaveBeenCalledWith(`/cupping/cva/sess-1?lot=${LOT}`))
      expect(find).toHaveBeenCalledWith(LOT)
      expect(onMissing).not.toHaveBeenCalled()
      expect(replace).not.toHaveBeenCalledWith('/cupping')
    })

    it('a lot on no specialty list is missing, as before', async () => {
      find.mockResolvedValue(null)
      const { onMissing } = setup({ samples: [lot(OTHER)], loading: false, phone: false })
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/cupping'))
      expect(onMissing).toHaveBeenCalledTimes(1)
    })

    it('a failed lookup is missing', async () => {
      find.mockRejectedValue(new Error('Could not look up the lot'))
      const { onMissing } = setup({ samples: [lot(OTHER)], loading: false, phone: false })
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/cupping'))
      expect(onMissing).toHaveBeenCalledTimes(1)
    })

    it('the queue wins: a lot in the queue is never looked up', () => {
      setup({ samples: [lot(LOT)], loading: false, phone: false })
      expect(find).not.toHaveBeenCalled()
    })

    it('a failed queue load does not look up', () => {
      setup({ samples: [], loading: false, phone: false, failed: true })
      expect(find).not.toHaveBeenCalled()
    })

    it('selects the opening lot on a phone while the lookup runs', () => {
      find.mockReturnValue(new Promise(() => {}))
      const { setActiveId } = setup({ samples: [lot(OTHER, table(1))], loading: false, phone: true })
      expect(setActiveId).toHaveBeenCalledWith(OTHER)
    })

    it('looks up once, even when the queue re-renders during the lookup', async () => {
      let resolve!: (v: string | null) => void
      find.mockReturnValue(new Promise<string | null>(r => (resolve = r)))
      const { rerender } = setup({ samples: [lot(OTHER)], loading: false, phone: false })
      rerender({ samples: [lot(OTHER)], loading: false, phone: false })
      rerender({ samples: [lot(OTHER)], loading: false, phone: false })
      resolve('sess-1')
      await waitFor(() => expect(replace).toHaveBeenCalledWith(`/cupping/cva/sess-1?lot=${LOT}`))
      expect(find).toHaveBeenCalledTimes(1)
    })
  })
})
