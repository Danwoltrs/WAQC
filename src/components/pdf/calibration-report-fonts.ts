import { Font } from '@react-pdf/renderer'
import type { Locale } from '@/lib/calibration/i18n'

/**
 * Fonts for the calibration report PDF. Helvetica has no Chinese or Japanese,
 * so the report sets Noto Sans and falls back to Noto Sans SC / JP glyph by
 * glyph. The CJK files are large (6 to 11 MB) and react-pdf fetches every
 * family in a fallback chain, so they join the chain only when the report has
 * CJK text: a Portuguese report with Portuguese notes never loads them. Only
 * the glyphs used are embedded, so the PDF itself stays small.
 */

const GSTATIC = 'https://fonts.gstatic.com/s'

const FAMILIES = {
  NotoSans: {
    400: `${GSTATIC}/notosans/v42/o-0mIpQlx3QUlC5A4PNB6Ryti20_6n1iPHjcz6L1SoM-jCpoiyD9A99d.ttf`,
    700: `${GSTATIC}/notosans/v42/o-0mIpQlx3QUlC5A4PNB6Ryti20_6n1iPHjcz6L1SoM-jCpoiyAaBN9d.ttf`,
  },
  // Simplified Chinese; it also carries kana, so it backs up Japanese text.
  NotoSansSC: {
    400: `${GSTATIC}/notosanssc/v41/k3kCo84MPvpLmixcA63oeAL7Iqp5IZJF9bmaG9_FnYw.ttf`,
    700: `${GSTATIC}/notosanssc/v41/k3kCo84MPvpLmixcA63oeAL7Iqp5IZJF9bmaGzjCnYw.ttf`,
  },
  // Japanese glyph shapes for the kanji Chinese and Japanese draw differently.
  NotoSansJP: {
    400: `${GSTATIC}/notosansjp/v57/-F6jfjtqLzI2JPCgQBnw7HFyzSD-AsregP8VFBEj75s.ttf`,
    700: `${GSTATIC}/notosansjp/v57/-F6jfjtqLzI2JPCgQBnw7HFyzSD-AsregP8VFPYk75s.ttf`,
  },
} as const

let registered = false

export function registerReportFonts(): void {
  if (registered) return
  registered = true
  for (const [family, weights] of Object.entries(FAMILIES)) {
    Font.register({
      family,
      fonts: Object.entries(weights).map(([weight, src]) => ({ src, fontWeight: Number(weight) })),
    })
  }
}

const CJK = /[⺀-鿿豈-﫿＀-￯]/
const KANA = /[぀-ヿ]/

/** The fallback chain for a report in `locale` whose text (all of it, joined) is `text`. */
export function reportFontFamily(locale: Locale, text: string): string[] {
  if (locale !== 'zh' && locale !== 'ja' && !CJK.test(text)) return ['NotoSans']
  if (locale === 'ja' || (locale !== 'zh' && KANA.test(text))) return ['NotoSans', 'NotoSansJP', 'NotoSansSC']
  return ['NotoSans', 'NotoSansSC']
}
