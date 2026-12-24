'use client'

import { useEffect, useRef, useState } from 'react'
import { HOUSE_CC } from '@/lib/approval-notification/resolve-panels'
import { isValidEmail } from '@/lib/html'
import type { RequestDraft } from '@/lib/ss-tracker/send'
import type { RequestKind } from '@/lib/ss-tracker/types'

export type AskLang = 'en' | 'pt'

/** A To or language change asks for a new preview this long after the last change. */
export const REPREVIEW_MS = 400

const LIST_CHANGED = 'The list changed. Close and try again.'
const PICK_ERRORS = new Set(['mixed_shippers', 'mixed_labs', 'unknown_row', 'finished_row', 'no_shipper'])

/** What the sender reads when POST /api/ss-tracker/requests says no. */
export function requestErrorText(status: number, body: unknown, fallback: string): string {
  const b = (body ?? {}) as { error?: unknown; addresses?: unknown }
  const message = typeof b.error === 'string' && b.error ? b.error : null
  if (status === 400) {
    if (b.error === 'empty_to') return 'Add at least one address in To.'
    if (b.error === 'invalid_address') {
      const list = Array.isArray(b.addresses) ? b.addresses.join(', ') : ''
      return `Check the addresses: ${list}`
    }
    if (typeof b.error === 'string' && PICK_ERRORS.has(b.error)) return LIST_CHANGED
    return fallback
  }
  if (status === 502) return `Email not sent: ${message ?? 'the mail server did not answer'}`
  return message ?? fallback
}

/** The server's log warning, read as a sentence that starts with "Sent, but". */
export function logWarningText(logError: string): string {
  return /^sent, but/i.test(logError) ? logError : `Sent, but the log could not be saved: ${logError}`
}

const sameEmail = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

interface Options { lab: string | null; kind: RequestKind; rowKeys: string[] }

/**
 * One shipper's request: the preview (on mount, then again 400 ms after a To or language change,
 * since the server greets whoever is in To), the chips and subject the sender edits, and the send.
 * Head office is never a chip: the server always copies it. A send goes out once: from the click
 * until the answer Send is off, and once sent it stays off.
 */
export function useAskRequest({ lab, kind, rowKeys }: Options) {
  const url = `/api/ss-tracker/requests${lab ? `?lab=${encodeURIComponent(lab)}` : ''}`
  const [draft, setDraft] = useState<RequestDraft | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [to, setToState] = useState<string[]>([])
  const [cc, setCc] = useState<string[]>([])
  const [subject, setSubjectState] = useState('')
  const [lang, setLangState] = useState<AskLang>('en')
  const [previewing, setPreviewing] = useState(true)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const loadedRef = useRef(false)
  const subjectTouched = useRef(false)
  // Set from the click until the answer (and for good once sent): a second click finds it set.
  const sendLock = useRef(false)

  const post = (body: Record<string, unknown>) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, rowKeys, ...body }),
    })

  /** The first preview posts no To (the server fills it from the ticked contacts); later ones post both. */
  const preview = async (chosen?: { to: string[]; lang: AskLang }) => {
    const n = ++seq.current
    setPreviewing(true)
    setPreviewError(null)
    try {
      const res = await post({ action: 'preview', ...(chosen ?? {}) })
      const body = await res.json().catch(() => null)
      if (n !== seq.current) return
      if (!res.ok) {
        setDraft(null)
        setPreviewError(requestErrorText(res.status, body, 'Could not prepare the email.'))
        return
      }
      const next = body as RequestDraft
      setDraft(next)
      if (!subjectTouched.current) setSubjectState(next.subject)
      if (!loadedRef.current) {
        loadedRef.current = true
        setLoaded(true)
        setToState(next.to)
        setCc(next.cc.filter((e) => !sameEmail(e, HOUSE_CC)))
        setLangState(next.lang)
      }
    } catch {
      if (n !== seq.current) return
      setDraft(null)
      setPreviewError('Could not prepare the email.')
    } finally {
      if (n === seq.current) setPreviewing(false)
    }
  }

  /** Forgets the preview that is waiting or out: its answer, when it comes, is dropped. */
  const dropPending = () => {
    seq.current++
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  useEffect(() => {
    void preview()
    return dropPending
    // Once per shipper: the dialog mounts this hook again for the next one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** A preview for the To and language now chosen, after the sender pauses; any older answer is dropped. */
  const schedule = (chosen: { to: string[]; lang: AskLang }) => {
    dropPending()
    setPreviewing(true)
    setSendError(null)
    timer.current = setTimeout(() => {
      timer.current = null
      void preview(chosen)
    }, REPREVIEW_MS)
  }

  const setTo = (next: string[]) => {
    setToState(next)
    schedule({ to: next, lang })
  }
  const setLang = (next: AskLang) => {
    setLangState(next)
    schedule({ to, lang: next })
  }
  const setSubject = (next: string) => {
    subjectTouched.current = true
    setSubjectState(next)
  }
  const retryPreview = () => {
    dropPending()
    void preview(loadedRef.current ? { to, lang } : undefined)
  }

  const invalid = [...to, ...cc].filter((e) => !isValidEmail(e))
  const canSend = !!draft && !previewing && !sending && !sent && to.length > 0 && invalid.length === 0

  /** Sends what the sender sees. Resolves with the log warning on success, or null when nothing went out. */
  const send = async (): Promise<{ logError: string | null } | null> => {
    if (sendLock.current || !canSend) return null
    sendLock.current = true
    setSending(true)
    setSendError(null)
    try {
      const res = await post({ action: 'send', lang, to, cc, subject })
      const body = await res.json().catch(() => null)
      if (res.ok && body?.ok) {
        setSent(true)
        return { logError: typeof body.logError === 'string' ? body.logError : null }
      }
      setSendError(requestErrorText(res.status, body, 'Could not send the request.'))
    } catch {
      setSendError('Could not reach the server. Check the row before sending again: the email may have gone out.')
    } finally {
      setSending(false)
    }
    sendLock.current = false
    return null
  }

  return {
    draft, loaded, to, cc, subject, lang, previewing, previewError, sending, sent, sendError, canSend,
    setTo, setCc, setSubject, setLang, retryPreview, send,
  }
}
