import { formatNumber, t } from './i18n'
import type { CalibrationSample, Locale } from './types'

/** "1,100–1,250 masl" in the reader's language; as written when it is not numbers. */
export function formatAltitude(locale: Locale, altitude: string | null | undefined): string | null {
  if (!altitude) return null
  if (!/^\d+(–\d+)?$/.test(altitude)) return altitude
  const alt = altitude.split('–').map((n) => formatNumber(locale, Number(n), 0)).join('–')
  return t(locale, 'altitude_value', { alt })
}

/** The farm, unless the lot is already named after it. */
export function farmBesideName(sample: Pick<CalibrationSample, 'name' | 'farm'>): string | null {
  if (!sample.farm) return null
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  return plain(sample.name ?? '').includes(plain(sample.farm)) ? null : sample.farm
}

/**
 * Everything written on a lot, in one run under its name on the TV and in
 * the report (kept to two lines there): where it grows, the farm and its
 * producer, how high, what and how it was grown, the crop, the screen, the
 * exporter, the quality and the reference.
 */
export function lotFactsLine(locale: Locale, sample: CalibrationSample): string {
  return [
    [sample.origin, sample.region].filter(Boolean).join(', '),
    farmBesideName(sample),
    sample.producer,
    formatAltitude(locale, sample.altitude),
    sample.variety,
    sample.process,
    sample.crop_year,
    // "17/18" says nothing more beside "NY2 17/18 SS FC"
    sample.screen && sample.quality?.includes(sample.screen) ? null : sample.screen,
    sample.exporter,
    sample.quality,
    sample.reference,
  ]
    .filter(Boolean)
    .join(' · ')
}
