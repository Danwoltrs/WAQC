'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CuppingScoreBody } from '@/lib/cupping/lab-card'
import type { ScoreLock } from '@/lib/cupping/score-lock'
import { readLocalCard, removeLocalCard, writeLocalCard, type LocalCard } from './local-card'

/** Calibration's timings: a pause before a server save, and the wait before a retry. */
export const SAVE_DELAY_MS = 600
export const RETRY_MS = 4_000

const LOCKED_FALLBACK = 'This lot is locked.'

export type PhoneSaveState = 'idle' | 'local' | 'saving' | 'saved' | 'error' | 'locked'

export interface AutosaveLot {
  id: string
  hasServerRow: boolean
  lock: ScoreLock | null
}

export interface PhoneAutosaveConfig {
  cupperId: string
  lots: AutosaveLot[]
  bodyFor: (sampleId: string) => CuppingScoreBody | null
  localCardFor: (sampleId: string) => LocalCard | null
  finished: (sampleId: string) => boolean
  restore: (sampleId: string, card: LocalCard) => void
  /** Each 2xx for a lot: the page notes the server has this cupper's row, so a remount saves it to the server. */
  onSaved?: (sampleId: string) => void
  /**
   * The page's lots whose phone card has been weighed against this page load.
   * Kept by the page across remounts of the view: a lot in it is never restored
   * again, as the page's maps may hold newer scores than the card.
   */
  reconciled?: Set<string>
}

export interface PhoneAutosave {
  stateOf: (sampleId: string) => PhoneSaveState
  lockMessage: (sampleId: string) => string | null
  /** Call after every edit of a lot. */
  changed: (sampleId: string) => void
  /** Call when the cupper moves off a lot. */
  leave: (sampleId: string) => void
}

interface LotView {
  state: PhoneSaveState
  lockMessage: string | null
}

type Outcome =
  | { kind: 'ok' }
  | { kind: 'locked'; message: string }
  | { kind: 'refused' }
  | { kind: 'retry' }

async function post(sampleId: string, body: CuppingScoreBody, keepalive: boolean): Promise<Outcome> {
  try {
    const res = await fetch(`/api/samples/${sampleId}/cupping-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive,
    })
    if (res.ok) return { kind: 'ok' }
    if (res.status === 423) {
      let message = LOCKED_FALLBACK
      try {
        const data = (await res.json()) as { error?: unknown } | null
        if (typeof data?.error === 'string' && data.error.trim()) message = data.error
      } catch {
        // No JSON: keep the fallback.
      }
      return { kind: 'locked', message }
    }
    if (res.status >= 400 && res.status < 500) return { kind: 'refused' }
    return { kind: 'retry' }
  } catch {
    return { kind: 'retry' }
  }
}

/**
 * The save bookkeeping, outside React so its functions stay stable. It reads
 * the page only through `config()`, the latest committed config.
 */
function createAutosave(config: () => PhoneAutosaveConfig, show: (id: string, view: LotView) => void) {
  let live = false
  const seen = new Set<string>()
  const sent = new Set<string>()
  const locked = new Set<string>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const inFlight = new Set<string>()
  /** A send asked for during a flight, and whether it must use keepalive. */
  const queued = new Map<string, boolean>()
  const pendingChanges = new Set<string>()
  const pendingLeaves = new Set<string>()
  /** A restored lot → the tick its restore commits on; then it takes the change path. */
  const restored = new Map<string, number>()

  const setState = (id: string, state: PhoneSaveState) => {
    if (live) show(id, { state, lockMessage: null })
  }
  const lock = (id: string, message: string | null) => {
    locked.add(id)
    clearTimer(id)
    if (live) show(id, { state: 'locked', lockMessage: message })
  }
  const onServer = (id: string) =>
    sent.has(id) || !!config().lots.find((l) => l.id === id)?.hasServerRow

  function clearTimer(id: string) {
    const timer = timers.get(id)
    if (timer === undefined) return
    clearTimeout(timer)
    timers.delete(id)
  }
  function arm(id: string, ms: number) {
    clearTimer(id)
    timers.set(id, setTimeout(() => send(id, false), ms))
  }

  /** Sends the lot as it is now; an unfinished phone-only card stays on the phone. */
  function send(id: string, keepalive: boolean) {
    clearTimer(id)
    if (locked.has(id)) return
    if (inFlight.has(id)) {
      queued.set(id, keepalive || (queued.get(id) ?? false))
      setState(id, 'saving')
      return
    }
    const cfg = config()
    if (!onServer(id) && !cfg.finished(id)) {
      setState(id, 'local')
      return
    }
    const body = cfg.bodyFor(id)
    if (!body) return
    inFlight.add(id)
    setState(id, 'saving')
    void post(id, body, keepalive).then((outcome) => settle(id, outcome))
  }

  function settle(id: string, outcome: Outcome) {
    inFlight.delete(id)
    const again = queued.get(id)
    queued.delete(id)
    if (outcome.kind === 'locked') {
      lock(id, outcome.message)
      return
    }
    if (outcome.kind === 'ok') {
      sent.add(id)
      removeLocalCard(config().cupperId, id)
      // Even after unmount: a keepalive flush that lands later still counts.
      config().onSaved?.(id)
    }
    if (again !== undefined) {
      send(id, again)
      return
    }
    if (outcome.kind === 'ok') {
      setState(id, timers.has(id) ? 'saving' : 'saved')
      return
    }
    setState(id, 'error')
    if (outcome.kind === 'retry' && live && !timers.has(id)) arm(id, RETRY_MS)
  }

  function change(id: string, keepalive: boolean) {
    if (locked.has(id)) return
    if (onServer(id)) {
      setState(id, 'saving')
      arm(id, SAVE_DELAY_MS)
      return
    }
    // Phone-only: the phone keeps the newest card until the server has it.
    const cfg = config()
    const card = cfg.localCardFor(id)
    if (card) writeLocalCard(cfg.cupperId, id, card)
    send(id, keepalive)
  }

  function process(keepalive = false) {
    const changes = [...pendingChanges]
    pendingChanges.clear()
    for (const id of changes) change(id, keepalive)
    const leaves = [...pendingLeaves]
    pendingLeaves.clear()
    for (const id of leaves) if (timers.has(id)) send(id, keepalive)
  }

  function flushAll() {
    process(true)
    for (const id of [...timers.keys()]) send(id, true)
  }

  return {
    noteChange: (id: string) => void pendingChanges.add(id),
    noteLeave: (id: string) => void pendingLeaves.add(id),
    /** After the commit of `tick`: restored lots now due, then changes, then leaves. */
    process(tick: number) {
      for (const [id, due] of restored) {
        if (due > tick) continue
        restored.delete(id)
        pendingChanges.add(id)
      }
      process()
    },
    flushAll,
    start() {
      live = true
    },
    stop() {
      live = false
      flushAll()
    },
    /**
     * First sight of each lot: a lock, the server's row, or a card kept on the
     * phone. A restored card goes through the change path on the next tick, once
     * the restore has committed (a finished one is sent at once). True when a
     * card was restored, so the caller bumps the tick.
     *
     * With the page's `reconciled` set, a card is weighed once per page load,
     * not once per mount: back on a lot already weighed, the page's maps win
     * and a card still on the phone only shows its ring.
     */
    see(tick: number): boolean {
      let any = false
      const cfg = config()
      const reconciled = cfg.reconciled
      for (const lot of cfg.lots) {
        if (seen.has(lot.id)) continue
        seen.add(lot.id)
        if (lot.lock?.locked) {
          lock(lot.id, lot.lock.message)
          continue
        }
        if (reconciled?.has(lot.id)) {
          if (!lot.hasServerRow && readLocalCard(cfg.cupperId, lot.id)) setState(lot.id, 'local')
          continue
        }
        if (lot.hasServerRow) removeLocalCard(cfg.cupperId, lot.id)
        else {
          const card = readLocalCard(cfg.cupperId, lot.id)
          if (card) {
            cfg.restore(lot.id, card)
            setState(lot.id, 'local')
            restored.set(lot.id, tick + 1)
            any = true
          }
        }
        reconciled?.add(lot.id)
      }
      return any
    },
  }
}

export function usePhoneAutosave(config: PhoneAutosaveConfig): PhoneAutosave {
  // The page mutates its maps in place: read them through the latest config, after commit.
  const configRef = useRef(config)
  configRef.current = config

  const [view, setView] = useState<Record<string, LotView>>({})
  const [tick, setTick] = useState(0)
  const tickRef = useRef(tick)
  tickRef.current = tick
  const [autosave] = useState(() =>
    createAutosave(
      () => configRef.current,
      (id, next) =>
        setView((prev) =>
          prev[id]?.state === next.state && prev[id]?.lockMessage === next.lockMessage
            ? prev
            : { ...prev, [id]: next },
        ),
    ),
  )

  // Declared first so the lot and change effects below run with it live.
  useEffect(() => {
    autosave.start()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') autosave.flushAll()
    }
    const onPageHide = () => autosave.flushAll()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      autosave.stop()
    }
  }, [autosave])

  const lotKey = config.lots.map((l) => l.id).join('\n')
  useEffect(() => {
    if (autosave.see(tickRef.current)) setTick((t) => t + 1)
  }, [autosave, lotKey])

  useEffect(() => {
    autosave.process(tick)
  }, [autosave, tick])

  const changed = useCallback(
    (id: string) => {
      autosave.noteChange(id)
      setTick((t) => t + 1)
    },
    [autosave],
  )
  const leave = useCallback(
    (id: string) => {
      autosave.noteLeave(id)
      setTick((t) => t + 1)
    },
    [autosave],
  )
  const stateOf = useCallback((id: string) => view[id]?.state ?? 'idle', [view])
  const lockMessage = useCallback((id: string) => view[id]?.lockMessage ?? null, [view])

  return useMemo(
    () => ({ stateOf, lockMessage, changed, leave }),
    [stateOf, lockMessage, changed, leave],
  )
}
