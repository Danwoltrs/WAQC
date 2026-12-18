import { LOCALES, isLocale, type Locale } from '../types'
import { UI, type UiKey } from './ui'
import { DEFECT_TERMS, FORM_TERMS, ROLE_TERMS, WHEEL_TERMS } from './terms'

export type { UiKey }
export { LOCALES, isLocale }
export type { Locale }

/** Each language in its own words, for the language picker. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  pt: 'Português',
  zh: '中文',
  ja: '日本語',
}

/** BCP-47 tags, for <html lang> and number formatting. */
export const LOCALE_TAGS: Record<Locale, string> = { en: 'en', pt: 'pt-BR', zh: 'zh-CN', ja: 'ja-JP' }

const IDX: Record<Exclude<Locale, 'en'>, 0 | 1 | 2> = { pt: 0, zh: 1, ja: 2 }

/** A UI string, with {placeholders} filled. */
export function t(locale: Locale, key: UiKey, vars?: Record<string, string | number>): string {
  let s = UI[locale]?.[key] ?? UI.en[key] ?? key
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
  return s
}

function lookup(table: Record<string, readonly [string, string, string]>, locale: Locale, word: string, caseless: boolean): string {
  if (locale === 'en' || !word) return word
  const entry = table[caseless ? word.trim().toLowerCase() : word]
  return entry ? entry[IDX[locale]] : word
}

/**
 * Languages whose cuppers keep the English coffee terms (attributes, scale
 * words, defects, the wheel) while the rest of the page is in their own
 * language: Brazilian cuppers say "Strictly Soft", "Flavor", "Phenolic".
 */
export const ENGLISH_TERMS: ReadonlySet<Locale> = new Set<Locale>(['pt'])

const termLocale = (locale: Locale): Locale => (ENGLISH_TERMS.has(locale) ? 'en' : locale)

/** A form attribute or scale word ("Acidity", "Soft"). */
export function formTerm(locale: Locale, word: string): string {
  return lookup(FORM_TERMS, termLocale(locale), word, true)
}

/**
 * The English name under a form attribute where the page is in Chinese or
 * Japanese ("フレグランス/アロマ" over "Fragrance/Aroma"): the forms, the SCA
 * and the trade say them in English. Null where nothing would differ.
 */
export function formEnglish(locale: Locale, word: string): string | null {
  if (locale !== 'zh' && locale !== 'ja') return null
  return formTerm(locale, word) === word ? null : word
}

/** A cup defect ("Phenolic"). */
export function defectTerm(locale: Locale, word: string): string {
  return lookup(DEFECT_TERMS, termLocale(locale), word, true)
}

export function roleTerm(locale: Locale, role: string): string {
  if (locale === 'en') return role.charAt(0).toUpperCase() + role.slice(1)
  return lookup(ROLE_TERMS, locale, role, true)
}

/** A flavour-wheel name ("Blackberry", "Sour/Fermented"). */
export function wheelTerm(locale: Locale, name: string): string {
  return lookup(WHEEL_TERMS, termLocale(locale), name, false)
}

/** The leaf of a wheel path, translated. */
export function wheelLeaf(locale: Locale, path: string[]): string {
  return wheelTerm(locale, path[path.length - 1] ?? '')
}

/** A number in the reader's language, at most `digits` decimals. */
export function formatNumber(locale: Locale, n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–'
  return new Intl.NumberFormat(LOCALE_TAGS[locale], { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n)
}
