'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { Globe } from 'lucide-react'
import { LOCALES, LOCALE_NAMES, LOCALE_TAGS, type Locale } from '@/lib/calibration/i18n'
import { useI18n } from '../i18n-context'
import { initialLocale, saveLocale } from './client'

/** The guest's language: their saved choice, else English. */
export function useGuestLocale(): [Locale, (l: Locale) => void] {
  const [locale, set] = useState<Locale>('en')
  useEffect(() => set(initialLocale()), [])
  useEffect(() => {
    document.documentElement.lang = LOCALE_TAGS[locale]
  }, [locale])
  return [
    locale,
    (l) => {
      set(l)
      saveLocale(l)
    },
  ]
}

// An unfolded foldable held sideways (about 900 × 640) is short: the side-by-side
// layout drops the bottom bar and shows the scores sooner.
const WIDE = '(min-width: 1024px), (min-width: 880px) and (orientation: landscape)'

function subscribeWide(cb: () => void) {
  const mq = window.matchMedia(WIDE)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

/** A desktop-wide screen: the guest pages switch to the lab's table layout. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false)
}

/** Native select: the phone's own picker is the easiest thing to tap. */
export function LanguageSelect({ value, onChange }: { value: Locale; onChange: (l: Locale) => void }) {
  const i = useI18n()
  return (
    <label className="relative flex h-9 shrink-0 items-center gap-1.5 rounded-full border-[0.5px] border-border bg-card pl-2.5 pr-3 text-[13px] font-medium">
      <Globe className="h-4 w-4 text-muted-foreground" aria-hidden />
      <span>{value.toUpperCase()}</span>
      <select
        aria-label={i.t('language')}
        value={value}
        onChange={(e) => onChange(e.target.value as Locale)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {LOCALES.map((l) => (
          <option key={l} value={l}>{LOCALE_NAMES[l]}</option>
        ))}
      </select>
    </label>
  )
}

export function Brand() {
  return (
    <span className="flex shrink-0 items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logos/wolthers-logo-green.svg" alt="Wolthers & Associates" className="h-5 w-auto dark:hidden" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logos/wolthers-logo-off-white.svg" alt="Wolthers & Associates" className="hidden h-5 w-auto dark:block" />
    </span>
  )
}

/** A centred message card: not found, not open yet, errors. */
export function Notice({ title, body, action }: { title?: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="mx-auto mt-10 max-w-md px-2 text-center">
      {title && <h1 className="mb-2 text-[18px] font-semibold">{title}</h1>}
      <p className="text-[14px] text-muted-foreground">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
