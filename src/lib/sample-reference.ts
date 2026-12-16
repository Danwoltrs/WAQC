/**
 * What a lot is called on screen.
 *
 * Nobody outside the lab quotes the internal SAN- lab number: a pre-shipment
 * sample is the exporter's own sample number, a shipment sample is its
 * container and its ICO. The tin sleeve, the public certificate page and the
 * PSS picker already follow that rule — this is the in-app version, so the
 * cupping surfaces agree with the paper the counterparty is holding.
 *
 * The internal SAN- lab number is never a fallback: a lot that carries no
 * identifier of its own gets an empty `primary`, and `isInternal` says so.
 *
 * A type or stocklot sample also has a TS- running number (`offer_number`),
 * which is meant to be shown. It names the lot only when nothing else does: a
 * type sample may be taken in with no reference at all.
 */

export interface SampleReferenceSource {
  sample_type?: string | null
  exporter_sample_number?: string | null
  container_nr?: string | null
  ico_number?: string | null
  /** TS-0042/26, a type or stocklot sample's running number. */
  offer_number?: string | null
}

export interface SampleReference {
  /** Leads the label. Empty only when the sample carries no identifier at all. */
  primary: string
  /** The lot's other identifier — a shipment sample carries both container and ICO. */
  secondary: string | null
  /** True when the lot carries no identifier of its own (`primary` is empty). */
  isInternal: boolean
}

const str = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).trim()
  return s === '' ? null : s
}

/**
 * True for the internal SAN- lab number, rejected prefix included
 * ("SAN-00940/26", "R-SAN-00940/26"). Legacy lots (split_numbering=false) were
 * certified under their lab number, so a certificate number can be one: treat
 * it as absent wherever a person would see it.
 */
export function isLabNumber(value: unknown): boolean {
  return /^(R-)?SAN-/i.test(String(value ?? '').trim())
}

/** The certificate number when it is a real one; null when absent or a legacy lab number. */
export function shownCertificateNumber(value: unknown): string | null {
  const s = str(value)
  return s && !isLabNumber(s) ? s : null
}

/**
 * SS leads with its container and carries the ICO alongside; PSS leads with the
 * exporter's sample number. A lot whose declared type has no matching field
 * falls through to whatever identifier it does carry, so an SS entered before
 * its container was known still shows its ICO rather than SAN-.
 */
export function resolveSampleReference(sample: SampleReferenceSource): SampleReference {
  const type = String(sample.sample_type || '').toLowerCase()
  const container = str(sample.container_nr)
  const ico = str(sample.ico_number)
  const exporterSample = str(sample.exporter_sample_number)

  if (type === 'ss') {
    const primary = container || ico
    if (primary) {
      return { primary, secondary: container && ico ? ico : null, isInternal: false }
    }
  }

  if (type === 'pss' && exporterSample) {
    return { primary: exporterSample, secondary: null, isInternal: false }
  }

  const fallback = exporterSample || container || ico
  if (fallback) {
    return {
      primary: fallback,
      secondary: fallback === container && ico ? ico : null,
      isInternal: false,
    }
  }

  const offer = str(sample.offer_number)
  if (offer) return { primary: offer, secondary: null, isInternal: false }

  return { primary: '', secondary: null, isInternal: true }
}

/** The reference and its companion as one string: "HASU 155.201-6 · 002/1649/0185". */
export function formatSampleReference(sample: SampleReferenceSource): string {
  const ref = resolveSampleReference(sample)
  return [ref.primary, ref.secondary].filter(Boolean).join(' · ')
}

/** Which of the lot's own identifiers names it; the samples list prints the tag beside the value. */
export type SampleIdentifierTag = 'CTR' | 'ICO' | 'SMP'

export interface SampleIdentifier {
  /** Null for a TS- number, which says what it is by itself. */
  tag: SampleIdentifierTag | null
  value: string
}

/**
 * The lot's own identifier as the samples list shows it: the container, else
 * the ICO, else the exporter's sample number (the order Daniel confirmed for
 * the Reference column), else a type or stocklot sample's TS- number. Null when
 * the lot carries none of them.
 */
export function sampleIdentifier(
  sample: Pick<SampleReferenceSource, 'container_nr' | 'ico_number' | 'exporter_sample_number' | 'offer_number'>,
): SampleIdentifier | null {
  const container = str(sample.container_nr)
  if (container) return { tag: 'CTR', value: container }
  const ico = str(sample.ico_number)
  if (ico) return { tag: 'ICO', value: ico }
  const exporterSample = str(sample.exporter_sample_number)
  if (exporterSample) return { tag: 'SMP', value: exporterSample }
  const offer = str(sample.offer_number)
  if (offer) return { tag: null, value: offer }
  return null
}

export interface SampleLabelSource extends Pick<SampleReferenceSource, 'container_nr' | 'ico_number' | 'exporter_sample_number' | 'offer_number'> {
  certificate_id?: string | null
  certificate_number?: string | null
}

/**
 * What names a sample on screen, one contract of a lot included: its
 * certificate number once one is issued, else its own identifier with its
 * tag. Null when it has neither. Never the SAN- lab number, which exists
 * only so each contract of a lot has a sample row of its own
 * (2026-09-30: "we only use that on the backend").
 */
export function sampleLabel(sample: SampleLabelSource): { tag: SampleIdentifierTag | null; value: string } | null {
  const certificate = sample.certificate_id ? shownCertificateNumber(sample.certificate_number) : null
  if (certificate) return { tag: null, value: certificate }
  return sampleIdentifier(sample)
}

/** The label as one string, tag included ("SMP 144/26"); `fallback` for a sample with no label. */
export function sampleLabelText(sample: SampleLabelSource, fallback = 'Sample'): string {
  const label = sampleLabel(sample)
  if (!label) return fallback
  return label.tag ? `${label.tag} ${label.value}` : label.value
}

/**
 * The short name a cupping or grading tab gives a lot: a PSS's exporter sample
 * number, an SS's ICO (else container), else any identifier it carries. Null
 * when it carries none; the caller supplies a neutral fallback ("Sample 3").
 * Never the SAN lab number, never the certificate (cuppers work before one
 * exists, and it hints at the client).
 */
export function sampleShortName(
  sample: Pick<SampleReferenceSource, 'sample_type' | 'container_nr' | 'ico_number' | 'exporter_sample_number' | 'offer_number'>,
): string | null {
  const type = String(sample.sample_type || '').toLowerCase()
  if (type === 'pss') return str(sample.exporter_sample_number) ?? sampleIdentifier(sample)?.value ?? null
  if (type === 'ss') return str(sample.ico_number) ?? str(sample.container_nr) ?? sampleIdentifier(sample)?.value ?? null
  return sampleIdentifier(sample)?.value ?? null
}
