import React from 'react'
import { Document, Image, Page, Path, StyleSheet, Svg, Text, View, type Styles } from '@react-pdf/renderer'
import { PALETTE } from '@/components/cupping/cva/wheel/palette'
import { MAX_DOTS, dots, mixWhite, splitRows, wedgeCounts, wedgeDepth, type Dot } from '@/lib/calibration/agreement'
import { LOCALE_TAGS, defectTerm, roleTerm, t, wheelLeaf, type Locale } from '@/lib/calibration/i18n'
import { NODES, VIEW, arcPathD } from '@/lib/cva/flavor-wheel-data'
import type { CalibrationReport, ReportLot, ReportNote } from '@/lib/calibration/report'
import type { CalibrationSample } from '@/lib/calibration/types'

/**
 * The calibration report as a PDF: what the TV shows, slide for page, in the
 * reader's language. A cover with the table, one page per lot (aromas and
 * flavors and defects by name with how many cuppers named each, then every
 * note) and the preferred lots with the ranking comments. A guest's copy
 * names companies only and marks the reader's own notes.
 */

export interface CalibrationReportPdfProps {
  report: CalibrationReport
  locale: Locale
  /** Font fallback chain, from reportFontFamily(). */
  fontFamily: string[]
  /** Cupper names under the notes (staff copy); a guest copy has none to show. */
  showNames: boolean
  /** Lot names and details; off for a blind table before the reveal. */
  showLots: boolean
  /** The Wolthers logo as a PNG data URI; the name in text when missing. */
  logo: string | null
}

type Style = Styles[string]

/** The wheel's hub label sits on its centre: 168 pt wheel, ~22 pt of text. */
const WHEEL_HUB_TOP = 168 / 2 - 12

const INK = '#151618'
const CHARCOAL = '#333333'
const MUTED = '#6b6f76'
const OLIVE = '#556b2f'
const REF = '#4d7a16'
const YOU = '#257de0'
const NEUTRAL = '#efeee9'
const DOT_RING = '#c9c8c2'
const CHIP = '#f1f0ec'
const RULE = '#e4e3de'

const s = StyleSheet.create({
  // No lineHeight here: react-pdf drops every `render` node (page numbers,
  // the running head) on a page that sets one.
  page: { paddingTop: 44, paddingBottom: 58, paddingHorizontal: 44, fontSize: 10, color: INK },
  footer: { position: 'absolute', left: 44, right: 44, bottom: 26, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7.5, color: MUTED },
  running: { position: 'absolute', left: 44, right: 44, top: 22, fontSize: 7.5, color: MUTED },
  eyebrow: { fontSize: 7.5, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase', color: OLIVE },
  // Chinese and Japanese are not tracked out.
  untracked: { letterSpacing: 0 },
  // cover
  coverLogo: { width: 150, height: 40.2, marginBottom: 64 },
  logoText: { fontSize: 13, fontWeight: 700, color: OLIVE },
  coverTitle: { fontSize: 30, fontWeight: 700, color: CHARCOAL, lineHeight: 1.15, marginTop: 6 },
  coverMeta: { fontSize: 11, color: MUTED, marginTop: 8, lineHeight: 1.4 },
  companies: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 22 },
  counts: { fontSize: 11, marginTop: 16 },
  contents: { marginTop: 36, borderTopWidth: 0.5, borderTopColor: RULE },
  contentsRow: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: RULE },
  contentsN: { width: 26, fontWeight: 700 },
  contentsName: { flex: 1, lineHeight: 1.4 },
  contentsFacts: { color: MUTED },
  // lot
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 },
  headText: { flex: 1, paddingRight: 16 },
  headLogo: { width: 78, height: 20.9, marginTop: 2 },
  title: { fontSize: 20, fontWeight: 700, color: CHARCOAL, lineHeight: 1.2, marginTop: 3 },
  facts: { fontSize: 9, color: MUTED, marginTop: 4, lineHeight: 1.4 },
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 7.5, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase', color: MUTED, marginBottom: 7 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: CHIP, borderRadius: 9, paddingVertical: 2.5, paddingLeft: 7, paddingRight: 3, marginRight: 4, marginBottom: 4 },
  chipDot: { width: 6, height: 6, borderRadius: 3, marginRight: 4 },
  chipLabel: { fontSize: 9, fontWeight: 700, lineHeight: 1.2 },
  chipCount: { fontSize: 7.5, color: MUTED, backgroundColor: '#ffffff', borderRadius: 6, minWidth: 14, paddingHorizontal: 3, marginLeft: 4, textAlign: 'center', lineHeight: 1.3 },
  hint: { fontSize: 7.5, color: MUTED, marginTop: 3, lineHeight: 1.4 },
  flavors: { flexDirection: 'row', alignItems: 'flex-start' },
  hub: { position: 'absolute', left: 0, right: 0, top: WHEEL_HUB_TOP, alignItems: 'center' },
  hubN: { fontSize: 14, fontWeight: 700, color: CHARCOAL, lineHeight: 1 },
  hubLabel: { fontSize: 6.5, color: MUTED, marginTop: 2 },
  agreement: { flex: 1, paddingLeft: 20, paddingTop: 4 },
  agreeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4.5 },
  familyDot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  agreeName: { width: 116, fontSize: 9.5, lineHeight: 1.3, paddingRight: 6 },
  agreeCount: { marginLeft: 8, fontSize: 8, color: MUTED },
  keys: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, fontSize: 7.5, color: MUTED },
  key: { flexDirection: 'row', alignItems: 'center', marginRight: 10, marginTop: 2 },
  keyDot: { width: 7, height: 7, borderRadius: 3.5, marginRight: 3 },
  empty: { color: MUTED, lineHeight: 1.4 },
  note: { marginBottom: 10 },
  noteText: { fontSize: 10, lineHeight: 1.45 },
  noteBy: { flexDirection: 'row', alignItems: 'center', marginTop: 2, fontSize: 7.5, color: MUTED, lineHeight: 1.4 },
  refDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: REF, marginRight: 4 },
  // ranking
  rankRow: { flexDirection: 'row', marginBottom: 11 },
  rankN: { width: 18, height: 18, borderRadius: 9, backgroundColor: CHIP, marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  // Noto Sans sits digits 1.8 pt below the middle of a line-height-1 box: the
  // negative margin lifts the number onto the circle's centre (measured).
  rankNText: { fontSize: 8.5, fontWeight: 700, lineHeight: 1, marginTop: -3.6 },
  rankBody: { flex: 1 },
  rankLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  rankName: { flex: 1, fontSize: 10.5, fontWeight: 700, paddingRight: 10, lineHeight: 1.3 },
  rankPoints: { fontSize: 8, color: MUTED },
  rankBar: { height: 4, backgroundColor: OLIVE, borderTopRightRadius: 2, borderBottomRightRadius: 2, marginTop: 3 },
})

const cjk = (locale: Locale) => locale === 'zh' || locale === 'ja'

function lotTitle(locale: Locale, sample: CalibrationSample, showLots: boolean): string {
  return showLots && sample.name ? sample.name : t(locale, 'sample_n', { n: sample.position })
}

function lotFacts(sample: CalibrationSample): string {
  return [[sample.origin, sample.region].filter(Boolean).join(', '), sample.exporter, sample.process, sample.crop_year, sample.quality]
    .filter(Boolean)
    .join(' · ')
}

function Logo({ logo, style }: { logo: string | null; style: Style }) {
  // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf images take no alt
  if (logo) return <Image src={logo} style={style} />
  return <Text style={s.logoText}>Wolthers & Associates</Text>
}

function Footer({ title }: { title: string }) {
  return (
    <View style={s.footer} fixed>
      <Text>{title} · Wolthers & Associates</Text>
      <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  )
}

function Chip({ label, count, color }: { label: string; count: number; color?: string }) {
  return (
    <View style={s.chip} wrap={false}>
      {color && <View style={[s.chipDot, { backgroundColor: color }]} />}
      <Text style={s.chipLabel}>{label}</Text>
      <Text style={s.chipCount}>{count}</Text>
    </View>
  )
}

/* ---------- flavors: the wheel beside one dot per cupper ---------- */

const WHEEL = 168
const DOTS_W = 150
const DOT_FILL: Record<Exclude<Dot, 'none'>, string> = { host: REF, me: YOU, cupper: CHARCOAL }
const RING = { borderTopWidth: 0.75, borderRightWidth: 0.75, borderBottomWidth: 0.75, borderLeftWidth: 0.75, borderTopColor: DOT_RING, borderRightColor: DOT_RING, borderBottomColor: DOT_RING, borderLeftColor: DOT_RING }

function Wheel({ lot, locale }: { lot: ReportLot; locale: Locale }) {
  const counts = wedgeCounts(lot.descriptors)
  return (
    <View style={{ width: WHEEL, height: WHEEL }}>
      <Svg width={WHEEL} height={WHEEL} viewBox={`0 0 ${VIEW} ${VIEW}`}>
        {NODES.map((n) => {
          // Unnamed wedges sit back in one flat neutral; named ones take their
          // wheel colour, deeper as more of the table named them. Mixed, not
          // made transparent, so it prints the same on any paper or viewer.
          const depth = wedgeDepth(counts.get(n.path.join('>')) ?? 0, lot.scored_by)
          return <Path key={n.path.join('>')} d={arcPathD(n.r0, n.r1, n.a0 + 0.004, n.a1 - 0.004)} fill={depth ? mixWhite(n.color, 1 - depth) : NEUTRAL} />
        })}
      </Svg>
      <View style={s.hub}>
        <Text style={s.hubN}>{lot.scored_by}</Text>
        <Text style={s.hubLabel}>{t(locale, 'cuppers')}</Text>
      </View>
    </View>
  )
}

function DotsView({ row, total }: { row: ReportLot['descriptors'][number]; total: number }) {
  if (total > MAX_DOTS) {
    const w = (n: number) => (n / total) * DOTS_W
    const me = row.me ? 1 : 0
    return (
      <View style={{ width: DOTS_W, height: 5, borderRadius: 2.5, backgroundColor: NEUTRAL, flexDirection: 'row', overflow: 'hidden' }}>
        <View style={{ width: w(row.hosts), backgroundColor: REF }} />
        <View style={{ width: w(me), backgroundColor: YOU }} />
        <View style={{ width: w(row.count - row.hosts - me), backgroundColor: CHARCOAL }} />
      </View>
    )
  }
  const gap = 3
  const size = Math.min(9, (DOTS_W - (total - 1) * gap) / Math.max(1, total))
  return (
    <View style={{ flexDirection: 'row' }}>
      {dots(row, total).map((d, k) => (
        <View
          key={k}
          style={[{ width: size, height: size, borderRadius: size / 2, marginLeft: k ? gap : 0 }, d === 'none' ? RING : { backgroundColor: DOT_FILL[d] }]}
        />
      ))}
    </View>
  )
}

function Agreement({ lot, locale }: { lot: ReportLot; locale: Locale }) {
  const { shown, rest } = splitRows(lot.descriptors, 14)
  const total = lot.scored_by
  const key = (fill: string | null, label: string) => (
    <View style={s.key}>
      <View style={[s.keyDot, fill ? { backgroundColor: fill } : RING]} />
      <Text>{label}</Text>
    </View>
  )
  return (
    <View style={s.agreement}>
      {shown.map((r) => (
        <View key={r.key} style={s.agreeRow} wrap={false}>
          <View style={[s.familyDot, { backgroundColor: PALETTE.get(r.path[0])?.fill ?? MUTED }]} />
          <Text style={[s.agreeName, r.count > 1 ? { fontWeight: 700 } : {}]}>{wheelLeaf(locale, r.path)}</Text>
          <DotsView row={r} total={total} />
          <Text style={s.agreeCount}>{t(locale, 'n_of_total', { n: r.count, total })}</Text>
        </View>
      ))}
      {rest.length > 0 && (
        <Text style={s.hint}>
          {t(locale, 'also_named', { list: rest.map((r) => (r.count > 1 ? `${wheelLeaf(locale, r.path)} (${r.count})` : wheelLeaf(locale, r.path))).join(', ') })}
        </Text>
      )}
      <View style={s.keys}>
        {key(CHARCOAL, t(locale, 'named_it'))}
        {lot.descriptors.some((d) => d.hosts > 0) && key(REF, t(locale, 'wolthers_reference'))}
        {lot.descriptors.some((d) => d.me) && key(YOU, t(locale, 'you'))}
        {key(null, t(locale, 'did_not_name'))}
      </View>
    </View>
  )
}

function NoteView({ note, locale, showNames }: { note: ReportNote; locale: Locale; showNames: boolean }) {
  const by = note.is_host
    ? [showNames ? note.name : '', t(locale, 'wolthers_reference')]
    : [note.is_me ? t(locale, 'you') : showNames ? note.name : '', note.company]
  const caption = by.filter(Boolean).join(' · ')
  return (
    <View style={s.note} wrap={note.text.length > 600}>
      <Text style={s.noteText}>{note.text}</Text>
      {caption && (
        <View style={s.noteBy}>
          {note.is_host && <View style={s.refDot} />}
          <Text>{caption}</Text>
        </View>
      )}
    </View>
  )
}

function Section({ title, locale, children }: { title: string; locale: Locale; children: React.ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={[s.sectionTitle, cjk(locale) ? s.untracked : {}]} minPresenceAhead={40}>{title}</Text>
      {children}
    </View>
  )
}

function CoverPage({ report, locale, showLots, logo, page }: { report: CalibrationReport; locale: Locale; showLots: boolean; logo: string | null; page: Style }) {
  const session = report.session
  const date = new Date(`${session.session_date}T12:00:00`).toLocaleDateString(LOCALE_TAGS[locale], { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <Page size="A4" style={page}>
      <Logo logo={logo} style={s.coverLogo} />
      <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>{t(locale, 'report_title')}</Text>
      <Text style={s.coverTitle}>{session.title}</Text>
      <Text style={s.coverMeta}>{[date, session.location].filter(Boolean).join(' · ')}</Text>
      {report.companies.length > 0 && (
        <View style={s.companies}>
          {report.companies.map((c) => (
            <View key={c.id} style={[s.chip, { paddingRight: 8 }]} wrap={false}>
              <Text style={s.chipLabel}>{c.name}</Text>
              <Text style={{ fontSize: 8, color: MUTED, marginLeft: 5 }}>{roleTerm(locale, c.role)}</Text>
            </View>
          ))}
        </View>
      )}
      <Text style={s.counts}>
        {t(locale, 'samples_count', { n: report.lots.length })} · {t(locale, 'report_cuppers', { n: report.cuppers })}
      </Text>
      {report.lots.length > 0 && (
        <View style={s.contents}>
          {report.lots.map((l) => {
            const facts = showLots ? lotFacts(l.sample) : ''
            return (
              <View key={l.sample.id} style={s.contentsRow} wrap={false}>
                <Text style={s.contentsN}>{l.sample.position}</Text>
                <Text style={s.contentsName}>
                  {lotTitle(locale, l.sample, showLots)}
                  {facts ? <Text style={s.contentsFacts}>{`  ${facts}`}</Text> : null}
                </Text>
              </View>
            )
          })}
        </View>
      )}
      <Footer title={session.title} />
    </Page>
  )
}

function LotPage({ lot, locale, showNames, showLots, logo, page, sessionTitle }: {
  lot: ReportLot; locale: Locale; showNames: boolean; showLots: boolean; logo: string | null; page: Style; sessionTitle: string
}) {
  const sample = lot.sample
  const title = lotTitle(locale, sample, showLots)
  const facts = showLots ? lotFacts(sample) : ''
  return (
    <Page size="A4" style={page}>
      {/* Repeats the lot on the pages its notes run on to. */}
      <Text
        style={s.running}
        fixed
        render={({ subPageNumber }) => (subPageNumber > 1 ? `${t(locale, 'sample_n', { n: sample.position })} · ${title}` : '')}
      />
      <View style={s.head}>
        <View style={s.headText}>
          <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>{t(locale, 'sample_n', { n: sample.position })}</Text>
          <Text style={s.title}>{title}</Text>
          {facts ? <Text style={s.facts}>{facts}</Text> : null}
        </View>
        <Logo logo={logo} style={s.headLogo} />
      </View>

      <Section title={t(locale, 'aromas_flavors')} locale={locale}>
        {lot.descriptors.length === 0 ? (
          <Text style={s.empty}>{t(locale, 'no_descriptors')}</Text>
        ) : (
          <View style={s.flavors}>
            <Wheel lot={lot} locale={locale} />
            <Agreement lot={lot} locale={locale} />
          </View>
        )}
      </Section>

      <Section title={t(locale, 'defects_found')} locale={locale}>
        {lot.defects.length === 0 ? (
          <Text style={s.empty}>{t(locale, 'no_defects')}</Text>
        ) : (
          <View style={s.chips}>
            {lot.defects.map((d) => <Chip key={d.defect} label={defectTerm(locale, d.defect)} count={d.cuppers} />)}
          </View>
        )}
      </Section>

      <Section title={t(locale, 'notes')} locale={locale}>
        {lot.notes.length === 0 ? (
          <Text style={s.empty}>{t(locale, 'no_notes')}</Text>
        ) : (
          lot.notes.map((n) => <NoteView key={n.participant_id} note={n} locale={locale} showNames={showNames} />)
        )}
      </Section>
      <Footer title={sessionTitle} />
    </Page>
  )
}

function RankingPage({ report, locale, showNames, showLots, logo, page }: {
  report: CalibrationReport; locale: Locale; showNames: boolean; showLots: boolean; logo: string | null; page: Style
}) {
  const byId = new Map(report.lots.map((l) => [l.sample.id, l.sample] as const))
  const top = Math.max(1, ...report.ranking.map((r) => r.points))
  return (
    <Page size="A4" style={page}>
      <View style={s.head}>
        <View style={s.headText}>
          <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>{t(locale, 'voters', { n: report.voters })}</Text>
          <Text style={s.title}>{t(locale, 'preferred_lots')}</Text>
        </View>
        <Logo logo={logo} style={s.headLogo} />
      </View>
      <View style={s.section}>
        {report.ranking.length === 0 ? (
          <Text style={s.empty}>{t(locale, 'no_rankings')}</Text>
        ) : (
          report.ranking.map((r, k) => {
            const sample = byId.get(r.sample_id)
            if (!sample) return null
            return (
              <View key={r.sample_id} style={s.rankRow} wrap={false}>
                <View style={[s.rankN, k === 0 ? { backgroundColor: OLIVE } : {}]}>
                  <Text style={[s.rankNText, k === 0 ? { color: '#ffffff' } : {}]}>{k + 1}</Text>
                </View>
                <View style={s.rankBody}>
                  <View style={s.rankLine}>
                    <Text style={s.rankName}>{lotTitle(locale, sample, showLots)}</Text>
                    <Text style={s.rankPoints}>
                      {r.points} {t(locale, 'points')}{r.first_votes > 0 ? ` · ${r.first_votes} ${t(locale, 'first_choice')}` : ''}
                    </Text>
                  </View>
                  <View style={[s.rankBar, { width: `${Math.max(1, (r.points / top) * 100)}%` }]} />
                </View>
              </View>
            )
          })
        )}
      </View>
      <Section title={t(locale, 'ranking_comments')} locale={locale}>
        {report.ranking_notes.length === 0 ? (
          <Text style={s.empty}>{t(locale, 'no_notes')}</Text>
        ) : (
          report.ranking_notes.map((n) => <NoteView key={n.participant_id} note={n} locale={locale} showNames={showNames} />)
        )}
      </Section>
      <Footer title={report.session.title} />
    </Page>
  )
}

export function CalibrationReportDocument({ report, locale, fontFamily, showNames, showLots, logo }: CalibrationReportPdfProps) {
  const page = { ...s.page, fontFamily }
  return (
    <Document
      title={`${report.session.title} · ${t(locale, 'report_title')}`}
      author="Wolthers & Associates"
      language={LOCALE_TAGS[locale]}
    >
      <CoverPage report={report} locale={locale} showLots={showLots} logo={logo} page={page} />
      {report.lots.map((lot) => (
        <LotPage key={lot.sample.id} lot={lot} locale={locale} showNames={showNames} showLots={showLots} logo={logo} page={page} sessionTitle={report.session.title} />
      ))}
      {report.lots.length > 1 && <RankingPage report={report} locale={locale} showNames={showNames} showLots={showLots} logo={logo} page={page} />}
    </Document>
  )
}
