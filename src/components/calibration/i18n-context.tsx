'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { buildLabels, type LabelGeo } from '@/components/cupping/cva/wheel/labels'
import {
  defectTerm, formEnglish, formatNumber, formTerm, roleTerm, t, wheelLeaf, wheelTerm, type Locale, type UiKey,
} from '@/lib/calibration/i18n'

export interface CalibrationI18n {
  locale: Locale
  t: (key: UiKey, vars?: Record<string, string | number>) => string
  form: (word: string) => string
  /** The English under an attribute's name in Chinese and Japanese; null otherwise. */
  formEn: (word: string) => string | null
  defect: (word: string) => string
  role: (role: string) => string
  wheel: (name: string) => string
  leaf: (path: string[]) => string
  num: (n: number | null | undefined, digits?: number) => string
  /** The flavour wheel's labels in this language (built once per language). */
  wheelLabels: readonly LabelGeo[] | undefined
}

const LABEL_CACHE = new Map<Locale, readonly LabelGeo[]>()

function labelsFor(locale: Locale): readonly LabelGeo[] | undefined {
  if (locale === 'en') return undefined
  let l = LABEL_CACHE.get(locale)
  if (!l) {
    l = buildLabels((name) => wheelTerm(locale, name))
    LABEL_CACHE.set(locale, l)
  }
  return l
}

export function makeI18n(locale: Locale): CalibrationI18n {
  return {
    locale,
    t: (key, vars) => t(locale, key, vars),
    form: (w) => formTerm(locale, w),
    formEn: (w) => formEnglish(locale, w),
    defect: (w) => defectTerm(locale, w),
    role: (r) => roleTerm(locale, r),
    wheel: (n) => wheelTerm(locale, n),
    leaf: (p) => wheelLeaf(locale, p),
    num: (n, digits = 2) => formatNumber(locale, n, digits),
    wheelLabels: labelsFor(locale),
  }
}

const Ctx = createContext<CalibrationI18n>(makeI18n('en'))

export function CalibrationI18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo(() => makeI18n(locale), [locale])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n(): CalibrationI18n {
  return useContext(Ctx)
}
