import React from 'react'
import { Circle, Document, Image, Page, Path, StyleSheet, Svg, Text, View, type Styles } from '@react-pdf/renderer'
import { PALETTE } from '@/components/cupping/cva/wheel/palette'
import { MAX_DOTS, dots, mixWhite, splitRows, wedgeCounts, wedgeDepth, type Dot } from '@/lib/calibration/agreement'
import { LOCALE_TAGS, defectTerm, formEnglish, formTerm, formatNumber, roleTerm, t, wheelLeaf, type Locale } from '@/lib/calibration/i18n'
import {
  canRadar, deviationStep, labelLines, radarGrid, radarPath, radarRows, radarXY, scalePos, valueRange, type AttributeRow,
} from '@/lib/calibration/attributes'
import { flightOf, flightsOf } from '@/lib/calibration/flights'
import { defectBars, isGraded, screenBars, type Grading } from '@/lib/calibration/grading'
import { NODES, VIEW, arcPathD } from '@/lib/cva/flavor-wheel-data'
import { overallRanking, type CalibrationReport, type ReportLot, type ReportNote, type ReportPerson } from '@/lib/calibration/report'
import type { CalibrationSample, CupLayout } from '@/lib/calibration/types'
import { CUP_CLEAN, CUP_CLEAN_EDGE, CUP_REJECTED, cupMapGeometry, cupParts, cupperNames, cuppersPrefix } from '@/lib/calibration/cup-map'
import { lotFactsLine } from '@/lib/calibration/lot-facts'
import { noteTerms, tallyTerms, type NoteTerm } from '@/lib/calibration/note-terms'
import { cupperLetters, cupperRows, furthestOn, hasTotals, niceDomain, signed, ticks } from '@/lib/calibration/standings'
import { quarter } from '@/lib/calibration/stats'

/**
 * The calibration report as a PDF: what the TV shows, slide for page, in the
 * reader's language. A cover with the table; per lot a page of aromas and
 * flavors, the cups as they stood with what each was rejected for and at what
 * intensity, then the notes (a tally of the words they share, then every
 * note), and a page of attributes (the table's radar in
 * a personal calibration, every cupper against the reference when the table
 * agreed to share) with the green grading when Wolthers graded the lot; then the
 * preferred lots with the ranking comments; to close, every lot's totals and
 * how far each cupper sat from the table. A guest's copy of a personal
 * calibration names companies only and marks the reader's own notes.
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
  /**
   * Staff copy with names on: every cupper's scores even in a personal
   * calibration. Never set on a guest copy; the table sharing does that.
   */
  everyCupper?: boolean
  /** The Wolthers logo as a PNG data URI; the name in text when missing. */
  logo: string | null
  /** Each lot's label photos as JPEG data URIs, by sample id; shown only with showLots. */
  labelPhotos?: Record<string, string[]>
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
const BAND = '#e2e1dc'
const ABOVE = '#c4512f'
const BELOW = '#5f5aa8'
const DEFECT = '#8a5a33'
/** A4 less the side margins. */
const CW = 595.28 - 88
/** The notes tally: a term's width, then its dots up to the count. */
const TALLY_LABEL_W = 116
const TALLY_DOTS_W = (CW - 24) / 2 - TALLY_LABEL_W - 14 - 6
/** Terms per tally column. */
const TALLY_ROWS = 8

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
  coverLogo: { width: 150, height: 40.2, marginBottom: 64, alignSelf: 'center' },
  logoText: { fontSize: 13, fontWeight: 700, color: OLIVE },
  coverTitle: { fontSize: 30, fontWeight: 700, color: CHARCOAL, lineHeight: 1.15, marginTop: 6 },
  coverMeta: { fontSize: 11, color: MUTED, marginTop: 8, lineHeight: 1.4 },
  companies: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 22 },
  counts: { fontSize: 11, marginTop: 16 },
  contents: { marginTop: 36, borderTopWidth: 0.5, borderTopColor: RULE },
  contentsRow: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: RULE },
  contentsN: { width: 26, fontWeight: 700 },
  contentsFlight: { marginTop: 8, paddingBottom: 3, fontSize: 8, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: 0.8, borderBottomWidth: 0.5, borderBottomColor: RULE },
  contentsName: { flex: 1, maxLines: 2, textOverflow: 'ellipsis' },
  contentsFacts: { color: MUTED, fontSize: 9 },
  // lot
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 },
  headText: { flex: 1, paddingRight: 16 },
  headLogo: { width: 78, height: 20.9, marginTop: 2 },
  title: { fontSize: 20, fontWeight: 700, color: CHARCOAL, lineHeight: 1.2, marginTop: 3 },
  facts: { fontSize: 9, color: MUTED, marginTop: 4, lineHeight: 1.4, maxLines: 2, textOverflow: 'ellipsis' },
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 7.5, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase', color: MUTED, marginBottom: 7 },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: CHIP, borderRadius: 9, paddingVertical: 2.5, paddingLeft: 7, paddingRight: 3, marginRight: 4, marginBottom: 4 },
  chipLabel: { fontSize: 9, fontWeight: 700, lineHeight: 1.2 },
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
  // notes tally
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 7 },
  sectionAside: { fontSize: 7, color: MUTED },
  tally: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  tallyCol: { width: (CW - 24) / 2 },
  tallyHead: { fontSize: 7.5, color: MUTED, marginBottom: 5 },
  tallyRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  tallyLabel: { width: TALLY_LABEL_W, fontSize: 9.5, fontWeight: 700, lineHeight: 1.3, paddingRight: 6 },
  tallyCount: { width: 14, fontSize: 8, color: MUTED, textAlign: 'right' },
  tallyRule: { borderTopWidth: 0.5, borderTopColor: RULE, marginTop: 10, marginBottom: 12 },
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
  rankName: { flex: 1, fontSize: 10.5, fontWeight: 700, paddingRight: 10, lineHeight: 1.3, maxLines: 2, textOverflow: 'ellipsis' },
  rankPoints: { fontSize: 8, color: MUTED },
  rankFacts: { fontSize: 8, fontWeight: 400, color: MUTED },
  rankBar: { height: 4, backgroundColor: OLIVE, borderTopRightRadius: 2, borderBottomRightRadius: 2, marginTop: 3 },
})

const cjk = (locale: Locale) => locale === 'zh' || locale === 'ja'

// Line breaks without hyphens: Latin words stay whole; CJK may break between characters, except
// before closing punctuation and small kana or after an opening bracket. An empty part is a
// zero-width break point.
const CJK_CHAR = /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/
const NO_LINE_START = /[、。，．・：；！？）」』】〕〉》ーッャュョァィゥェォっゃゅょぁぃぅぇぉ々]/
const NO_LINE_END = /[（「『【〔〈《]/
const noHyphens = (word: string): string[] => {
  if (!CJK_CHAR.test(word)) return [word]
  const parts: string[] = []
  for (const c of word) {
    const prev = parts[parts.length - 1]
    if (prev !== undefined && !NO_LINE_START.test(c) && !NO_LINE_END.test(prev.slice(-1))) parts.push('', c)
    else if (prev !== undefined) parts[parts.length - 1] = prev + c
    else parts.push(c)
  }
  return parts
}

function lotTitle(locale: Locale, sample: CalibrationSample, showLots: boolean): string {
  return showLots && sample.name ? sample.name : t(locale, 'sample_n', { n: sample.position })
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

/* ---------- cups: as they stood, rejected ones called out ---------- */

/** Points per unit of the cup map: a 19 pt cup, 8.4 pt labels. */
const CUP_UNIT = 1.9

/** With the names shown (`who`), each word's cuppers go under it with their intensity. */
function CupMapView({ lot, layout, locale, who }: { lot: ReportLot; layout: CupLayout; locale: Locale; who?: Map<string, string> }) {
  const g = cupMapGeometry(
    lot.cups.map((c) => ({ cup: c.cup, flagged: c.flagged, parts: cupParts(c.defects, (d) => defectTerm(locale, d), who) })),
    layout,
  )
  const k = Math.min(CUP_UNIT, CW / g.width)
  const W = g.width * k
  const label = g.font * k
  const count = g.r * 1.05 * k
  return (
    <View style={{ width: W, height: g.height * k, position: 'relative' }} wrap={false}>
      <Svg width={W} height={g.height * k} viewBox={`0 0 ${g.width} ${g.height}`}>
        {g.callouts.map((c) => <Path key={`l${c.cup}`} d={c.path} fill="none" stroke={MUTED} strokeWidth={0.3} strokeLinecap="round" />)}
        {g.cups.map((c) => (
          <Circle
            key={c.cup}
            cx={c.x}
            cy={c.y}
            r={c.flagged ? g.r : g.r - 0.3}
            fill={c.flagged ? CUP_REJECTED : CUP_CLEAN}
            stroke={c.flagged ? CUP_REJECTED : CUP_CLEAN_EDGE}
            strokeWidth={c.flagged ? 0 : 0.6}
          />
        ))}
        {g.callouts.map((c) => <Circle key={`d${c.cup}`} cx={c.dot[0]} cy={c.dot[1]} r={0.75} fill={MUTED} />)}
      </Svg>
      {/* Svg text does not render: the counts and the labels are laid over the drawing. */}
      {g.cups.filter((c) => c.flagged > 0).map((c) => (
        <Text
          key={`n${c.cup}`}
          style={{ position: 'absolute', left: (c.x - g.r) * k, top: c.y * k - count * 0.6, width: g.r * 2 * k, fontSize: count, lineHeight: 1.2, fontWeight: 700, color: '#ffffff', textAlign: 'center' }}
        >
          {c.flagged}
        </Text>
      ))}
      {g.callouts.flatMap((c) =>
        c.lines.flatMap((l, n) => {
          // the smaller "2×" right-aligned in its column, on the word's baseline
          const top = l.y * k - label * 0.6
          const small = g.prefixFont * k
          return [
            <Text
              key={`p${c.cup}:${n}`}
              style={{ position: 'absolute', left: (c.prefix - 12) * k, top: top + 1.03 * (label - small), width: 12 * k, fontSize: small, lineHeight: 1.2, fontWeight: 700, color: MUTED, textAlign: 'right' }}
            >
              {cuppersPrefix(l.part)}
            </Text>,
            <Text key={`t${c.cup}:${n}`} style={{ position: 'absolute', left: l.x * k, top, width: (c.width + 24) * k, fontSize: label, lineHeight: 1.2, color: INK }}>
              {l.part.name}
              {l.part.who ? null : <Text style={{ fontWeight: 700, color: CUP_REJECTED }}>{` ${l.part.intensities.join(' ')}`}</Text>}
            </Text>,
          ]
        }),
      )}
      {g.callouts.flatMap((c) =>
        c.who.map((l, n) => {
          const size = g.whoFont * k
          return (
            <Text key={`w${c.cup}:${n}`} style={{ position: 'absolute', left: l.x * k, top: l.y * k - size * 0.6, width: (c.width + 24) * k, fontSize: size, lineHeight: 1.2, color: MUTED }}>
              {l.items.map((it, j) => (
                <Text key={j}>
                  {`${j > 0 ? ' · ' : ''}${it.name} `}
                  <Text style={{ fontWeight: 700, color: CUP_REJECTED }}>{String(it.intensity)}</Text>
                </Text>
              ))}
            </Text>
          )
        }),
      )}
    </View>
  )
}

/** What the numbers on the cup map are, in words: example numbers would read as the lot's own. */
function CupKey({ locale }: { locale: Locale }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 5 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: CUP_REJECTED, marginRight: 4 }} />
      <Text style={{ fontSize: 7.5, color: MUTED, marginRight: 12 }}>{t(locale, 'cup_key_cuppers')}</Text>
      <Text style={{ fontSize: 7.5, color: MUTED }}>
        <Text style={{ fontWeight: 700, color: CUP_REJECTED }}>{t(locale, 'cup_key_red')}</Text>
        {t(locale, 'cup_key_intensity')}
      </Text>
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

function Section({ title, aside, locale, children }: { title: string; aside?: string; locale: Locale; children: React.ReactNode }) {
  const heading = <Text style={[s.sectionTitle, cjk(locale) ? s.untracked : {}, aside ? { marginBottom: 0 } : {}]} minPresenceAhead={40}>{title}</Text>
  return (
    <View style={s.section}>
      {aside ? (
        // the heading keeps to the page the tally (which does not split) lands on
        <View style={s.sectionHead} minPresenceAhead={150}>
          {heading}
          <Text style={s.sectionAside}>{aside}</Text>
        </View>
      ) : heading}
      {children}
    </View>
  )
}

/** One term of the tally: what it is, a dot per cupper who wrote it, how many. */
function TallyRow({ term }: { term: NoteTerm }) {
  const fill = (term.family && PALETTE.get(term.family)?.fill) || MUTED
  const size = Math.min(6, TALLY_DOTS_W / (term.cuppers * 1.4))
  return (
    <View style={s.tallyRow} wrap={false}>
      <Text style={s.tallyLabel}>{term.label}</Text>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {Array.from({ length: term.cuppers }, (_, k) => (
          <View key={k} style={{ width: size, height: size, borderRadius: size / 2, marginLeft: k ? size * 0.4 : 0, backgroundColor: fill }} />
        ))}
      </View>
      <Text style={s.tallyCount}>{term.cuppers}</Text>
    </View>
  )
}

/**
 * The words the notes share, as on the TV: a dot per cupper who wrote each
 * term, the same word counted once in whatever language it was written,
 * flavours in their wheel family's colour beside body, acidity, finish and
 * the rest; terms written once listed underneath. Every note follows it.
 */
function NoteTally({ notes, locale }: { notes: ReportNote[]; locale: Locale }) {
  const { flavors, others, rest } = tallyTerms(noteTerms(notes, locale), TALLY_ROWS)
  if (!flavors.length && !others.length) return null
  const column = (title: string, list: NoteTerm[]) => (
    <View style={s.tallyCol}>
      {list.length > 0 && <Text style={s.tallyHead}>{title}</Text>}
      {list.map((term) => <TallyRow key={term.key} term={term} />)}
    </View>
  )
  const lower = (label: string) => label.toLocaleLowerCase(LOCALE_TAGS[locale])
  return (
    <View>
      <View style={s.tally} wrap={false}>
        {column(t(locale, 'notes_flavors'), flavors)}
        {column(t(locale, 'notes_structure'), others)}
      </View>
      {rest.length > 0 && (
        <Text style={s.hint}>
          {t(locale, 'also_named', { list: rest.map((r) => (r.cuppers > 1 ? `${lower(r.label)} (${r.cuppers})` : lower(r.label))).join(', ') })}
        </Text>
      )}
      <View style={s.tallyRule} />
    </View>
  )
}

function CoverPage({ report, locale, showLots, logo, page }: { report: CalibrationReport; locale: Locale; showLots: boolean; logo: string | null; page: Style }) {
  const session = report.session
  const date = new Date(`${session.session_date}T12:00:00`).toLocaleDateString(LOCALE_TAGS[locale], { day: 'numeric', month: 'long', year: 'numeric' })
  const sections = byFlight(report)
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
        // flights' headings take the room of the space above
        <View style={[s.contents, sections.length > 1 ? { marginTop: 18, borderTopWidth: 0 } : {}]}>
          {sections.map(({ flight, lots }, k) => (
            <React.Fragment key={flight ?? 0}>
              {flight !== null && (
                <Text style={[s.contentsFlight, k === 0 ? { marginTop: 0 } : {}, cjk(locale) ? s.untracked : {}]} minPresenceAhead={40}>{t(locale, 'flight_n', { n: flight })}</Text>
              )}
              {lots.map((l) => {
                const facts = showLots ? lotFactsLine(locale, l.sample) : ''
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
            </React.Fragment>
          ))}
        </View>
      )}
      <Footer title={session.title} />
    </Page>
  )
}

/** The lots a flight at a time; one section, `flight` null, for a session in one flight. */
function byFlight(report: CalibrationReport): { flight: number | null; lots: ReportLot[] }[] {
  const flights = flightsOf(report.lots.map((l) => l.sample))
  if (flights.length < 2) return [{ flight: null, lots: report.lots }]
  return flights.map((f) => ({ flight: f, lots: report.lots.filter((l) => flightOf(l.sample) === f) }))
}

/** Up to two of the lot's label photos side by side. */
function LabelPhotos({ photos }: { photos: string[] | undefined }) {
  if (!photos || photos.length === 0) return null
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
      {photos.slice(0, 2).map((src, i) => (
        <Image key={i} src={src} style={{ height: 120, objectFit: 'contain' }} />
      ))}
    </View>
  )
}

function LotPage({ lot, flight, layout, locale, showNames, showLots, logo, page, sessionTitle, who, labelPhotos }: {
  labelPhotos?: string[]
  lot: ReportLot; flight: number | null; layout: CupLayout; locale: Locale; showNames: boolean; showLots: boolean; logo: string | null; page: Style; sessionTitle: string
  /** The cuppers' names for the cup map, when the names are shown. */
  who?: Map<string, string>
}) {
  const sample = lot.sample
  const eyebrow = [flight !== null ? t(locale, 'flight_n', { n: flight }) : '', t(locale, 'sample_n', { n: sample.position })].filter(Boolean).join(' · ')
  const title = lotTitle(locale, sample, showLots)
  const facts = showLots ? lotFactsLine(locale, sample) : ''
  // a tally of one note would only repeat it
  const tally = lot.notes.length > 1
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
          <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>{eyebrow}</Text>
          <Text style={s.title}>{title}</Text>
          {facts ? <Text style={s.facts}>{facts}</Text> : null}
          {showLots && <LabelPhotos photos={labelPhotos} />}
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
        <CupMapView lot={lot} layout={layout} locale={locale} who={showNames ? who : undefined} />
        {lot.cups.some((c) => c.flagged > 0) && <CupKey locale={locale} />}
      </Section>

      <Section title={t(locale, 'notes')} aside={tally ? t(locale, 'notes_tally_hint', { n: lot.notes.length }) : undefined} locale={locale}>
        {lot.notes.length === 0 ? (
          <Text style={s.empty}>{t(locale, 'no_notes')}</Text>
        ) : (
          <>
            {tally && <NoteTally notes={lot.notes} locale={locale} />}
            {lot.notes.map((n) => <NoteView key={n.participant_id} note={n} locale={locale} showNames={showNames} />)}
          </>
        )}
      </Section>
      <Footer title={sessionTitle} />
    </Page>
  )
}

/* ---------- attributes: radar (personal) or every cupper (shared) ---------- */

const RADAR_W = 262
const RADAR_H = 236
const RADAR_R = 80
const LABEL_W = 60

function RadarView({ rows, locale }: { rows: AttributeRow[]; locale: Locale }) {
  const cx = RADAR_W / 2
  const cy = RADAR_H / 2
  const n = rows.length
  const grid = radarGrid(n, RADAR_R, cx, cy)
  const hi = radarPath(rows, (r) => valueRange(r)?.[1] ?? null, RADAR_R, cx, cy)
  const lo = radarPath(rows, (r) => valueRange(r)?.[0] ?? null, RADAR_R, cx, cy)
  const table = radarPath(rows, (r) => r.mean, RADAR_R, cx, cy)
  const ref = radarPath(rows, (r) => r.host, RADAR_R, cx, cy)
  const me = radarPath(rows, (r) => r.me, RADAR_R, cx, cy)
  return (
    <View style={{ width: RADAR_W, height: RADAR_H }}>
      <Svg width={RADAR_W} height={RADAR_H} viewBox={`0 0 ${RADAR_W} ${RADAR_H}`}>
        {/* The range band: the highest scores filled, the lowest cut back out in the paper's white. */}
        {hi && lo && <Path d={hi} fill={BAND} />}
        {hi && lo && <Path d={lo} fill="#ffffff" />}
        {grid.rings.map((d, k) => <Path key={k} d={d} fill="none" stroke={RULE} strokeWidth={0.6} />)}
        {grid.spokes.map(([x, y], k) => <Path key={`s${k}`} d={`M${cx} ${cy} L${x.toFixed(2)} ${y.toFixed(2)}`} stroke={RULE} strokeWidth={0.6} />)}
        {table && <Path d={table} fill="none" stroke={CHARCOAL} strokeWidth={1.4} strokeLinejoin="round" />}
        {ref && <Path d={ref} fill="none" stroke={REF} strokeWidth={1.4} strokeLinejoin="round" />}
        {me && <Path d={me} fill="none" stroke={YOU} strokeWidth={1.4} strokeLinejoin="round" />}
        {rows.map((r, k) => {
          if (r.mean === null) return null
          const [x, y] = radarXY(k, n, scalePos(r, r.mean), RADAR_R, cx, cy)
          return <Circle key={`v${k}`} cx={x} cy={y} r={1.8} fill={CHARCOAL} />
        })}
      </Svg>
      {rows.map((r, k) => {
        // Svg text does not render: the axis names are laid over the drawing.
        const [x, y] = radarXY(k, n, 1, RADAR_R + 6, cx, cy)
        const dx = x - cx
        const lines = headerLines(formTerm(locale, r.attribute), LABEL_W / 7.6)
        const en = formEnglish(locale, r.attribute)
        const lh = lines.length * 7.5 * 1.2 + (en ? 6 * 1.2 : 0)
        const side = Math.abs(dx) < RADAR_R * 0.3 ? 'mid' : dx > 0 ? 'right' : 'left'
        const top = side === 'mid' ? (y < cy ? y - lh - 1 : y + 1) : y - lh / 2
        const left = side === 'mid' ? x - LABEL_W / 2 : side === 'right' ? x + 1 : x - 1 - LABEL_W
        return (
          <View key={`l${k}`} style={{ position: 'absolute', left, top, width: LABEL_W }}>
            {lines.map((line, j) => (
              <Text key={j} style={{ fontSize: 7.5, color: MUTED, lineHeight: 1.2, textAlign: side === 'mid' ? 'center' : side === 'right' ? 'left' : 'right' }}>{line}</Text>
            ))}
            {en && <Text style={{ fontSize: 6, color: MUTED, lineHeight: 1.2, textAlign: side === 'mid' ? 'center' : side === 'right' ? 'left' : 'right' }}>{en}</Text>}
          </View>
        )
      })}
    </View>
  )
}

function LineKey({ color, label, band = false }: { color: string; label: string; band?: boolean }) {
  return (
    <View style={s.key}>
      <View style={{ width: 14, height: band ? 7 : 2, backgroundColor: color, marginRight: 3, borderRadius: band ? 1.5 : 1 }} />
      <Text>{label}</Text>
    </View>
  )
}

/** The English under an attribute's name in Chinese and Japanese. */
function EnglishName({ locale, word, size, center = false }: { locale: Locale; word: string; size: number; center?: boolean }) {
  const en = formEnglish(locale, word)
  return en ? <Text style={{ fontSize: size, color: MUTED, lineHeight: 1.2, textAlign: center ? 'center' : 'left' }}>{en}</Text> : null
}

/** Personal calibration: the radar with the table's range, the numbers beside it. */
function AttributeRadar({ rows, locale }: { rows: AttributeRow[]; locale: Locale }) {
  const axes = radarRows(rows)
  const radar = canRadar(axes)
  const hasRef = rows.some((r) => r.host !== null)
  const hasMe = rows.some((r) => r.me !== null)
  const n = (v: number | null) => formatNumber(locale, v)
  const cols = { name: 0, table: 38, ref: hasRef ? 44 : 0, me: hasMe ? 34 : 0, range: 52 }
  const head = (label: string, width: number) => <Text style={{ width, textAlign: 'right', fontSize: 7, color: MUTED }}>{label}</Text>
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {radar && <RadarView rows={axes} locale={locale} />}
        <View style={{ flex: 1, paddingLeft: radar ? 14 : 0 }}>
          <View style={{ flexDirection: 'row', paddingBottom: 4, borderBottomWidth: 0.5, borderBottomColor: RULE }}>
            <Text style={{ flex: 1, fontSize: 7 }}> </Text>
            {head(t(locale, 'table_short'), cols.table)}
            {hasRef && head('Wolthers', cols.ref)}
            {hasMe && head(t(locale, 'you'), cols.me)}
            {head(t(locale, 'range'), cols.range)}
          </View>
          {rows.map((r) => {
            const range = valueRange(r)
            return (
              <View key={r.attribute} style={{ flexDirection: 'row', paddingVertical: 3.5, borderBottomWidth: 0.5, borderBottomColor: RULE, alignItems: 'center' }} wrap={false}>
                <View style={{ flex: 1, paddingRight: 4 }}>
                  {/* a Chinese or Japanese name has the row to itself, the English under it */}
                  {(cjk(locale) ? [formTerm(locale, r.attribute)] : labelLines(formTerm(locale, r.attribute))).map((l, j) => (
                    <Text key={j} style={{ fontSize: 8, lineHeight: 1.25 }}>{l}</Text>
                  ))}
                  <EnglishName locale={locale} word={r.attribute} size={6.5} />
                </View>
                <Text style={{ width: cols.table, textAlign: 'right', fontSize: 8.5, fontWeight: 700 }}>{n(r.mean)}</Text>
                {hasRef && <Text style={{ width: cols.ref, textAlign: 'right', fontSize: 8.5, color: REF }}>{n(r.host)}</Text>}
                {hasMe && <Text style={{ width: cols.me, textAlign: 'right', fontSize: 8.5, fontWeight: 700, color: YOU }}>{n(r.me)}</Text>}
                <Text style={{ width: cols.range, textAlign: 'right', fontSize: 8, color: MUTED }}>{range ? `${n(range[0])}–${n(range[1])}` : '–'}</Text>
              </View>
            )
          })}
        </View>
      </View>
      <View style={[s.keys, { marginTop: 10 }]}>
        <LineKey color={CHARCOAL} label={t(locale, 'table_average')} />
        {hasRef && <LineKey color={REF} label={t(locale, 'wolthers_reference')} />}
        {hasMe && <LineKey color={YOU} label={t(locale, 'you')} />}
        {radar && <LineKey color={BAND} label={t(locale, 'lowest_to_highest')} band />}
      </View>
    </View>
  )
}

/**
 * A column header over as many lines as it needs. react-pdf breaks text at
 * spaces only, so a Japanese or Chinese name longer than the column
 * ("アフターテイスト") is cut into even pieces instead of running into the next.
 */
function headerLines(label: string, maxChars: number): string[] {
  // In em: a CJK character is a full em, a Latin letter about half, the slash a third.
  const width = (x: string) => [...x].reduce((a, c) => a + (c.charCodeAt(0) >= 0x2e80 ? 1 : c === '/' ? 0.35 : 0.55), 0)
  return labelLines(label).flatMap((line) => {
    if (width(line) <= maxChars || /\s/.test(line)) return [line]
    const slash = line.indexOf('/')
    if (slash > 0 && slash < line.length - 1) return headerLines(line.slice(0, slash + 1), maxChars).concat(headerLines(line.slice(slash + 1), maxChars))
    const parts = Math.ceil(line.length / maxChars)
    const size = Math.ceil(line.length / parts)
    return Array.from({ length: parts }, (_, k) => line.slice(k * size, (k + 1) * size))
  })
}

const STEP_FILL: Record<-2 | -1 | 0 | 1 | 2, { bg: string; ink: string }> = {
  [-2]: { bg: mixWhite(BELOW, 0.5), ink: INK },
  [-1]: { bg: mixWhite(BELOW, 0.82), ink: INK },
  0: { bg: CHIP, ink: INK },
  1: { bg: mixWhite(ABOVE, 0.82), ink: INK },
  2: { bg: mixWhite(ABOVE, 0.5), ink: INK },
}

/** Shared results: a row per cupper, a cell per attribute, tinted by distance from the reference. */
function AttributeGrid({ rows, people, locale, showNames }: { rows: AttributeRow[]; people: ReportPerson[]; locale: Locale; showNames: boolean }) {
  const scored = people.filter((p) => rows.some((r) => r.values.some((v) => v.by === p.id)))
  if (!scored.length) return <Text style={s.empty}>{t(locale, 'no_scores')}</Text>
  const hasRef = rows.some((r) => r.host !== null)
  const nameW = 112
  const colW = (CW - nameW) / rows.length
  const n = (v: number | null) => formatNumber(locale, v)
  const row = (key: string, label: React.ReactNode, cells: React.ReactNode[], top = false) => (
    <View key={key} style={{ flexDirection: 'row', alignItems: 'center', marginTop: top ? 6 : 0, marginBottom: 2 }} wrap={false}>
      <View style={{ width: nameW, paddingRight: 6 }}>{label}</View>
      {cells}
    </View>
  )
  const plain = (r: AttributeRow, text: string, color = INK) => (
    <View key={r.attribute} style={{ width: colW - 2, marginRight: 2, alignItems: 'center' }}>
      <Text style={{ fontSize: 8.5, fontWeight: 700, color }}>{text}</Text>
    </View>
  )
  return (
    <View>
      {row('head', <Text> </Text>, rows.map((r) => (
        <View key={r.attribute} style={{ width: colW, paddingHorizontal: 2 }}>
          {headerLines(formTerm(locale, r.attribute), (colW - 4) / 7.05).map((l, j) => <Text key={j} style={{ fontSize: 7, color: MUTED, textAlign: 'center', lineHeight: 1.2 }}>{l}</Text>)}
          <EnglishName locale={locale} word={r.attribute} size={5.5} center />
        </View>
      )))}
      {scored.map((p) => {
        const name = showNames && p.name ? p.name : null
        const main = p.is_me ? (name ? `${name} · ${t(locale, 'you')}` : t(locale, 'you')) : name ?? p.company ?? '–'
        const sub = p.is_host ? t(locale, 'wolthers_reference') : name || p.is_me ? p.company : null
        return row(
          p.id,
          <View>
            <Text style={{ fontSize: 8.5, lineHeight: 1.25, fontWeight: p.is_me ? 700 : 400, color: p.is_me ? YOU : INK }}>{main}</Text>
            {sub ? <Text style={{ fontSize: 6.5, color: MUTED, lineHeight: 1.2 }}>{sub}</Text> : null}
          </View>,
          rows.map((r) => {
            const v = r.values.find((x) => x.by === p.id)?.v ?? null
            const st = v === null ? { bg: '#ffffff', ink: MUTED } : p.is_host ? { bg: mixWhite(REF, 0.85), ink: INK } : STEP_FILL[deviationStep(v, r.host)]
            return (
              <View key={r.attribute} style={{ width: colW - 2, marginRight: 2, height: 18, borderRadius: 3, backgroundColor: st.bg, alignItems: 'center', justifyContent: 'center' }}>
                {/* Lifted as the ranking numbers are: Noto Sans digits sit low in a line-height-1 box. */}
                <Text style={{ fontSize: 8.5, color: st.ink, fontWeight: 700, lineHeight: 1, marginTop: -3.6 }}>{n(v)}</Text>
              </View>
            )
          }),
        )
      })}
      {row('avg', <Text style={{ fontSize: 8.5, fontWeight: 700 }}>{t(locale, 'table_average')}</Text>, rows.map((r) => plain(r, n(r.mean))), true)}
      {hasRef && row('ref', <Text style={{ fontSize: 8.5, fontWeight: 700, color: REF }}>{t(locale, 'wolthers_reference')}</Text>, rows.map((r) => plain(r, n(r.host), REF)))}
      {hasRef && (
        <View style={[s.keys, { marginTop: 10, alignItems: 'center' }]}>
          <Text style={{ marginRight: 6 }}>{t(locale, 'below_reference')}</Text>
          {([-2, -1, 0, 1, 2] as const).map((k) => (
            <View key={k} style={{ width: 22, height: 9, backgroundColor: STEP_FILL[k].bg, marginRight: 2, borderRadius: 2 }} />
          ))}
          <Text style={{ marginLeft: 4 }}>{t(locale, 'above_reference')}</Text>
          <Text style={{ marginLeft: 14 }}>{t(locale, 'deviation_hint')}</Text>
        </View>
      )}
    </View>
  )
}

/* ---------- green grading: defects and screens back to back ---------- */

const GRADE_BAR = 118

/**
 * Defects grow left from the centre line, named beside it; screens grow
 * right. The other measurements follow on one line, then the notes.
 */
function GradingBlock({ grading, locale }: { grading: Grading; locale: Locale }) {
  const n = (v: number | null, d = 2) => formatNumber(locale, v, d)
  const defects = defectBars(grading)
  const screens = screenBars(grading)
  const dMax = Math.max(1, ...defects.map(([, c]) => c))
  const sMax = Math.max(1, ...screens.map(([, p]) => p))
  const half = (CW - 1) / 2
  const facts: [string, string][] = []
  if (grading.moisture !== null) facts.push([t(locale, 'moisture'), `${n(grading.moisture, 1)}%`])
  if (grading.water_activity !== null) facts.push([t(locale, 'water_activity'), n(grading.water_activity, 3)])
  if (grading.density !== null) facts.push([t(locale, 'density'), `${n(grading.density, 0)} g/L`])
  if (grading.quakers !== null) facts.push([t(locale, 'quakers'), n(grading.quakers, 0)])
  if (grading.green_aspect) facts.push([t(locale, 'green_aspect'), formTerm(locale, grading.green_aspect)])
  if (grading.roast_aspect) facts.push([t(locale, 'roast_aspect'), formTerm(locale, grading.roast_aspect)])
  const split = [
    grading.primary !== null ? `${t(locale, 'primary')} ${n(grading.primary, 1)}` : null,
    grading.secondary !== null ? `${t(locale, 'secondary')} ${n(grading.secondary, 1)}` : null,
    defects.length ? t(locale, 'beans_in', { g: n(grading.sample_weight_g ?? 300, 0) }) : null,
  ].filter(Boolean).join(' · ')
  const halves = defects.length > 0 || screens.length > 0 || grading.total !== null
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, minHeight: 11.5, marginBottom: 2 }
  return (
    <View wrap={false}>
      {halves && (
        <View style={{ flexDirection: 'row' }}>
          <View style={{ width: half, paddingRight: 8 }}>
            <Text style={{ fontSize: 7.5, fontWeight: 700, textAlign: 'right' }}>
              {grading.total !== null ? t(locale, 'defects_n_equiv', { n: n(grading.total, 1) }) : t(locale, 'defects_equiv')}
            </Text>
            <Text style={{ fontSize: 7, color: MUTED, textAlign: 'right', marginBottom: 5, lineHeight: 1.3 }}>{split || ' '}</Text>
            {defects.map(([name, c]) => (
              <View key={name} style={[row, { justifyContent: 'flex-end' }]}>
                <Text style={{ fontSize: 8, marginRight: 4 }}>{c}</Text>
                <View style={{ width: Math.max(1.5, (c / dMax) * GRADE_BAR), height: 7, backgroundColor: DEFECT, borderTopLeftRadius: 2, borderBottomLeftRadius: 2 }} />
                <Text style={{ width: 84, fontSize: 8, color: MUTED, paddingLeft: 5, lineHeight: 1.2 }}>{defectTerm(locale, name)}</Text>
              </View>
            ))}
          </View>
          <View style={{ width: 1, backgroundColor: RULE }} />
          <View style={{ width: half, paddingLeft: 8 }}>
            <Text style={{ fontSize: 7.5, fontWeight: 700 }}>{t(locale, 'screen_distribution')}</Text>
            <Text style={{ fontSize: 7, color: MUTED, marginBottom: 5, lineHeight: 1.3 }}>{t(locale, 'pct_of_sample')}</Text>
            {screens.map(([sieve, p]) => (
              <View key={sieve} style={row}>
                <Text style={{ width: 34, fontSize: 8, color: MUTED }}>{sieve === 'below' ? t(locale, 'below') : sieve}</Text>
                <View style={{ width: Math.max(1.5, (p / sMax) * GRADE_BAR), height: 7, backgroundColor: OLIVE, borderTopRightRadius: 2, borderBottomRightRadius: 2 }} />
                <Text style={{ fontSize: 8, marginLeft: 4 }}>{`${n(p, 1)}%`}</Text>
              </View>
            ))}
            {!screens.length && <Text style={{ fontSize: 8, color: MUTED }}>–</Text>}
          </View>
        </View>
      )}
      {facts.length > 0 && (
        <View style={[{ flexDirection: 'row', flexWrap: 'wrap' }, halves ? { marginTop: 10, paddingTop: 7, borderTopWidth: 0.5, borderTopColor: RULE } : {}]}>
          {facts.map(([k, v], j) => (
            <Text key={k} style={{ fontSize: 8, lineHeight: 1.4, marginRight: 10 }}>
              <Text style={{ color: MUTED }}>{`${k} `}</Text>
              <Text style={{ fontWeight: 700 }}>{v}</Text>
              {j < facts.length - 1 ? <Text style={{ color: DOT_RING }}>{'   |'}</Text> : null}
            </Text>
          ))}
        </View>
      )}
      {grading.notes ? <Text style={{ fontSize: 8.5, color: MUTED, marginTop: 4, lineHeight: 1.4 }}>{grading.notes}</Text> : null}
    </View>
  )
}

/** Whether a lot gets its second page: someone scored an attribute, or Wolthers graded it. */
const hasAttributesPage = (lot: ReportLot, showLots: boolean) =>
  lot.attributes.some((r) => r.values.length > 0) || (showLots && isGraded(lot.sample.grading))

function AttributesPage({ lot, report, locale, showNames, showLots, everyCupper, logo, page }: {
  lot: ReportLot; report: CalibrationReport; locale: Locale; showNames: boolean; showLots: boolean; everyCupper: boolean; logo: string | null; page: Style
}) {
  const sample = lot.sample
  const scored = lot.attributes.some((r) => r.values.length > 0)
  return (
    <Page size="A4" style={page}>
      <View style={s.head}>
        <View style={s.headText}>
          <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>{`${t(locale, 'sample_n', { n: sample.position })} · ${t(locale, 'attribute_profile')}`}</Text>
          <Text style={s.title}>{lotTitle(locale, sample, showLots)}</Text>
        </View>
        <Logo logo={logo} style={s.headLogo} />
      </View>
      {scored && (
        <View style={[s.section, { marginBottom: 22 }]}>
          <Text style={[s.sectionTitle, cjk(locale) ? s.untracked : {}]}>{t(locale, 'attribute_profile')}</Text>
          {report.session.share_results || everyCupper ? (
            <AttributeGrid rows={lot.attributes} people={report.people} locale={locale} showNames={showNames} />
          ) : (
            <AttributeRadar rows={lot.attributes} locale={locale} />
          )}
        </View>
      )}
      {showLots && sample.grading && isGraded(sample.grading) && (
        <View style={s.section}>
          <Text style={[s.sectionTitle, cjk(locale) ? s.untracked : {}]}>{`${t(locale, 'green_grading')} · Wolthers`}</Text>
          <GradingBlock grading={sample.grading} locale={locale} />
        </View>
      )}
      <Footer title={report.session.title} />
    </Page>
  )
}

/**
 * `flight` null: the whole session's ranking, across every flight when
 * `overall`. The ranking comments go on the last one.
 */
function RankingPage({ report, flight, overall = false, comments, locale, showNames, showLots, logo, page }: {
  report: CalibrationReport; flight: number | null; overall?: boolean; comments: boolean; locale: Locale; showNames: boolean; showLots: boolean; logo: string | null; page: Style
}) {
  const byId = new Map(report.lots.map((l) => [l.sample.id, l.sample] as const))
  // Across flights a lot's bar is its share of the most its flight could give; within one, its points.
  const ranking = overall
    ? overallRanking(report).map((r) => ({ ...r, size: r.share }))
    : (flight === null ? report.ranking : report.ranking.filter((r) => r.flight === flight)).map((r, k) => ({ ...r, size: r.points, place: k + 1 }))
  const voters = flight === null ? report.voters : (report.flights.find((f) => f.flight === flight)?.voters ?? 0)
  const top = Math.max(Number.EPSILON, ...ranking.map((r) => r.size))
  return (
    <Page size="A4" style={page}>
      <View style={s.head}>
        <View style={s.headText}>
          <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>
            {[flight !== null ? t(locale, 'flight_n', { n: flight }) : overall ? t(locale, 'all_flights') : '', t(locale, 'voters', { n: voters })].filter(Boolean).join(' · ')}
          </Text>
          <Text style={s.title}>{t(locale, 'preferred_lots')}</Text>
          {overall && ranking.length > 0 ? <Text style={s.facts}>{t(locale, 'overall_hint')}</Text> : null}
        </View>
        <Logo logo={logo} style={s.headLogo} />
      </View>
      <View style={s.section}>
        {ranking.length === 0 ? (
          <Text style={s.empty}>{t(locale, 'no_rankings')}</Text>
        ) : (
          ranking.map((r) => {
            const sample = byId.get(r.sample_id)
            if (!sample) return null
            return (
              <View key={r.sample_id} style={s.rankRow} wrap={false}>
                <View style={[s.rankN, r.place === 1 ? { backgroundColor: OLIVE } : {}]}>
                  <Text style={[s.rankNText, r.place === 1 ? { color: '#ffffff' } : {}]}>{r.place}</Text>
                </View>
                <View style={s.rankBody}>
                  <View style={s.rankLine}>
                    <Text style={s.rankName}>
                      {lotTitle(locale, sample, showLots)}
                      {showLots && lotFactsLine(locale, sample) ? <Text style={s.rankFacts}>{`   ${lotFactsLine(locale, sample)}`}</Text> : null}
                    </Text>
                    <Text style={s.rankPoints}>
                      {overall ? `${Math.round(r.size * 100)}% · ${t(locale, 'flight_n', { n: r.flight })}` : `${r.points} ${t(locale, 'points')}`}
                      {r.first_votes > 0 ? ` · ${r.first_votes} ${t(locale, 'first_choice')}` : ''}
                    </Text>
                  </View>
                  <View style={[s.rankBar, { width: `${Math.max(1, (r.size / top) * 100)}%` }]} />
                </View>
              </View>
            )
          })
        )}
      </View>
      {comments && (
        <Section title={t(locale, 'ranking_comments')} locale={locale}>
          {report.ranking_notes.length === 0 ? (
            <Text style={s.empty}>{t(locale, 'no_notes')}</Text>
          ) : (
            report.ranking_notes.map((n) => <NoteView key={n.participant_id} note={n} locale={locale} showNames={showNames} />)
          )}
        </Section>
      )}
      <Footer title={report.session.title} />
    </Page>
  )
}

/* ---------- the close: every lot's totals, every cupper's distance ---------- */

const STRIP_LABEL = 150
const STRIP_VALUE = 62
const STRIP_GAP = 8
const STRIP_W = CW - STRIP_LABEL - STRIP_VALUE - STRIP_GAP * 2
const STRIP_ROW = 22
const DOT = '#8f9199'

/** The close of the report: a row a lot, a dot a cupper's total, the table's average and the reference. */
function ScoresPage({ report, locale, showLots, logo, page }: { report: CalibrationReport; locale: Locale; showLots: boolean; logo: string | null; page: Style }) {
  const st = report.standings!
  const byId = new Map(report.lots.map((l) => [l.sample.id, l.sample] as const))
  const domain = niceDomain(st.lots.flatMap((l) => l.values.map((v) => v.v)), st.total_range)
  const x = (v: number) => ((v - domain[0]) / (domain[1] - domain[0])) * STRIP_W
  const marks = ticks(domain)
  const flights = flightsOf(report.lots.map((l) => l.sample))
  const groups = flights.length > 1
    ? flights.map((f) => ({ flight: f as number | null, lots: st.lots.filter((l) => byId.get(l.sample_id) && flightOf(byId.get(l.sample_id)!) === f) }))
    : [{ flight: null, lots: st.lots }]
  const hasRef = st.lots.some((l) => l.ref !== null)
  // The reader's own totals, in blue on top; only a personal copy has one.
  const meId = report.people.find((p) => p.is_me)?.id ?? null
  const hasMe = meId !== null && st.lots.some((l) => l.values.some((v) => v.by === meId))
  const label = (id: string) => {
    const smp = byId.get(id)
    if (!smp) return ''
    return showLots && smp.name ? `${smp.position}. ${smp.name}` : t(locale, 'sample_n', { n: smp.position })
  }
  const mid = STRIP_ROW / 2
  const dot = (v: { by: string; v: number }, k: number, color: string, r: number) => (
    <View key={v.by} style={{ position: 'absolute', left: x(v.v) - r, top: mid - r + ((k % 5) - 2) * 1.6, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: color, borderWidth: 0.75, borderColor: '#ffffff' }} />
  )
  return (
    <Page size="A4" style={page}>
      <View style={s.head}>
        <View style={s.headText}>
          <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>{t(locale, 'samples_count', { n: st.lots.length })}</Text>
          <Text style={s.title}>{t(locale, 'scores_by_sample')}</Text>
          <Text style={s.facts} hyphenationCallback={noHyphens}>{t(locale, 'scores_by_sample_hint', { max: formatNumber(locale, st.total_range.max) })}</Text>
        </View>
        <Logo logo={logo} style={s.headLogo} />
      </View>
      <View style={{ flexDirection: 'row', height: 12 }}>
        <View style={{ width: STRIP_LABEL + STRIP_GAP }} />
        <View style={{ width: STRIP_W, position: 'relative' }}>
          {marks.map((v) => (
            <Text key={v} style={{ position: 'absolute', left: x(v) - 15, width: 30, textAlign: 'center', fontSize: 7, color: MUTED }}>{formatNumber(locale, v, 1)}</Text>
          ))}
        </View>
      </View>
      {groups.map((g) => (
        <React.Fragment key={g.flight ?? 0}>
          {g.flight !== null && (
            <Text style={[s.sectionTitle, { marginTop: 8, marginBottom: 2 }, cjk(locale) ? s.untracked : {}]} minPresenceAhead={STRIP_ROW}>{t(locale, 'flight_n', { n: g.flight })}</Text>
          )}
          {g.lots.map((l) => {
            const avg = quarter(l.mean)
            const ref = quarter(l.ref)
            return (
              <View key={l.sample_id} style={{ flexDirection: 'row', alignItems: 'center', height: STRIP_ROW }} wrap={false}>
                <Text style={{ width: STRIP_LABEL, fontSize: 9, maxLines: 1, textOverflow: 'ellipsis' }}>{label(l.sample_id)}</Text>
                <View style={{ width: STRIP_W, height: STRIP_ROW, marginLeft: STRIP_GAP, position: 'relative' }}>
                  {marks.map((v) => <View key={v} style={{ position: 'absolute', left: x(v), top: 0, width: 0.5, height: STRIP_ROW, backgroundColor: RULE }} />)}
                  {l.min !== null && l.max !== null && (
                    <View style={{ position: 'absolute', left: x(l.min), top: mid - 0.6, width: Math.max(0.5, x(l.max) - x(l.min)), height: 1.2, backgroundColor: BAND }} />
                  )}
                  {l.values.map((v, k) => (v.by === meId ? null : dot(v, k, DOT, 3.25)))}
                  {avg !== null && <View style={{ position: 'absolute', left: x(avg) - 1, top: mid - 7, width: 2, height: 14, borderRadius: 1, backgroundColor: INK }} />}
                  {ref !== null && (
                    <View style={{ position: 'absolute', left: x(ref) - 3.25, top: mid - 3.25, width: 6.5, height: 6.5, backgroundColor: REF, borderWidth: 0.75, borderColor: '#ffffff', transform: 'rotate(45deg)' }} />
                  )}
                  {l.values.map((v, k) => (v.by === meId ? dot(v, k, YOU, 3.75) : null))}
                </View>
                <Text style={{ width: STRIP_VALUE, marginLeft: STRIP_GAP, fontSize: 9 }}>
                  <Text style={{ fontWeight: 700 }}>{formatNumber(locale, avg)}</Text>
                  {l.sd !== null ? <Text style={{ fontSize: 7, color: MUTED }}>{`  ±${formatNumber(locale, l.sd, 1)}`}</Text> : null}
                </Text>
              </View>
            )
          })}
        </React.Fragment>
      ))}
      <View style={[s.keys, { marginTop: 10 }]}>
        <View style={s.key}><View style={[s.keyDot, { backgroundColor: DOT }]} /><Text>{t(locale, 'cuppers')}</Text></View>
        {hasMe && <View style={s.key}><View style={[s.keyDot, { backgroundColor: YOU }]} /><Text>{t(locale, 'you')}</Text></View>}
        <View style={s.key}><View style={{ width: 2, height: 9, borderRadius: 1, backgroundColor: INK, marginRight: 4 }} /><Text>{t(locale, 'table_average')}</Text></View>
        {hasRef && <View style={s.key}><View style={{ width: 6, height: 6, backgroundColor: REF, transform: 'rotate(45deg)', marginRight: 4 }} /><Text>{t(locale, 'wolthers_reference')}</Text></View>}
      </View>
      <Footer title={report.session.title} />
    </Page>
  )
}

/** Every cupper, closest to the table first. Names off: their company, with a letter when it sat several. */
function CuppersPage({ report, locale, showNames, logo, page }: { report: CalibrationReport; locale: Locale; showNames: boolean; logo: string | null; page: Style }) {
  const st = report.standings!
  const rows = cupperRows(report.people, st.cuppers)
  const letters = cupperLetters(rows.map((r) => r.p))
  const named = showNames && rows.some((r) => r.p.name)
  const hasRef = rows.some((r) => r.s.host_abs_dev !== null)
  const top = Math.max(0.5, ...rows.map((r) => r.s.mean_abs_dev ?? 0))
  const n = (v: number | null, d = 2) => (v === null ? '–' : formatNumber(locale, v, d))
  const who = (p: ReportPerson) => {
    if (named && p.name) return p.name
    const l = letters.get(p.id)
    return `${p.company ?? t(locale, 'cupper')}${l ? ` · ${l}` : ''}`
  }
  // Column widths, in points of the content width.
  const W = { who: named ? 96 : 150, company: named ? 104 : 0, lots: 28, dist: 0, bias: 34, far: cjk(locale) ? 100 : 84, ref: hasRef ? 42 : 0, cups: 34 }
  const spare = CW - Object.values(W).reduce((a, b) => a + b, 0)
  W.dist += spare
  const head = { fontSize: 7, color: MUTED }
  const cell = { fontSize: 8.5 }
  return (
    <Page size="A4" style={page}>
      <View style={s.head}>
        <View style={s.headText}>
          <Text style={[s.eyebrow, cjk(locale) ? s.untracked : {}]}>{t(locale, 'report_cuppers', { n: rows.length })}</Text>
          <Text style={s.title}>{t(locale, 'calibration_by_cupper')}</Text>
          <Text style={s.facts} hyphenationCallback={noHyphens}>{t(locale, 'calibration_by_cupper_hint')}</Text>
        </View>
        <Logo logo={logo} style={s.headLogo} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingBottom: 4, borderBottomWidth: 0.5, borderBottomColor: RULE }} fixed>
        <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.who }]}>{t(locale, 'cupper')}</Text>
        {named && <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.company }]}>{t(locale, 'company')}</Text>}
        <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.lots }]}>{t(locale, 'lots')}</Text>
        <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.dist }]}>{t(locale, 'distance_short')}</Text>
        <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.bias }]}>{t(locale, 'bias')}</Text>
        <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.far }]}>{t(locale, 'furthest_on')}</Text>
        {hasRef && <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.ref }]}>{t(locale, 'from_reference')}</Text>}
        <Text hyphenationCallback={noHyphens} style={[head, { paddingRight: 4, width: W.cups }]}>{t(locale, 'cups_flagged')}</Text>
      </View>
      {rows.map(({ p, s: c }) => {
        const gap = furthestOn(c)
        return (
          <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 5, borderBottomWidth: 0.5, borderBottomColor: RULE }} wrap={false}>
            <View style={{ width: W.who, flexDirection: 'row', alignItems: 'center', paddingRight: 4 }}>
              <Text hyphenationCallback={noHyphens} style={[cell, { fontWeight: 700, maxLines: 1, textOverflow: 'ellipsis', flexShrink: 1 }]}>{who(p)}</Text>
              {p.is_host && <View style={{ width: 5, height: 5, marginLeft: 5, backgroundColor: REF, transform: 'rotate(45deg)' }} />}
              {p.is_me && <Text style={{ fontSize: 6.5, fontWeight: 700, color: YOU, marginLeft: 5 }}>{t(locale, 'you')}</Text>}
            </View>
            {named && <Text hyphenationCallback={noHyphens} style={[cell, { width: W.company, color: MUTED, paddingRight: 4, maxLines: 1, textOverflow: 'ellipsis' }]}>{p.company ?? '–'}</Text>}
            <Text style={[cell, { width: W.lots }]}>{c.scored}</Text>
            <View style={{ width: W.dist, flexDirection: 'row', alignItems: 'center', paddingRight: 6 }}>
              <View style={{ width: Math.max(2, ((c.mean_abs_dev ?? 0) / top) * (W.dist - 34)), height: 4, backgroundColor: OLIVE, borderTopRightRadius: 2, borderBottomRightRadius: 2, marginRight: 4 }} />
              <Text style={cell}>{n(c.mean_abs_dev)}</Text>
            </View>
            <Text style={[cell, { width: W.bias }]}>{c.bias === null ? '–' : signed(c.bias, (v) => formatNumber(locale, v))}</Text>
            <Text hyphenationCallback={noHyphens} style={[cell, { width: W.far, maxLines: 1, textOverflow: 'ellipsis' }]}>
              {gap ? formTerm(locale, gap.attribute) : '–'}
              {gap ? <Text style={{ color: MUTED }}>{` ${signed(gap.bias, (v) => formatNumber(locale, v))}`}</Text> : null}
            </Text>
            {hasRef && <Text style={[cell, { width: W.ref }]}>{n(c.host_abs_dev)}</Text>}
            <Text style={[cell, { width: W.cups }]}>{c.cups_flagged}</Text>
          </View>
        )
      })}
      {rows.some((r) => r.p.is_host) && (
        <View style={[s.keys, { marginTop: 8 }]}>
          <View style={s.key}><View style={{ width: 6, height: 6, backgroundColor: REF, transform: 'rotate(45deg)', marginRight: 4 }} /><Text>{t(locale, 'wolthers_reference')}</Text></View>
        </View>
      )}
      <Footer title={report.session.title} />
    </Page>
  )
}

export function CalibrationReportDocument({ report, locale, fontFamily, showNames, showLots, everyCupper = false, logo, labelPhotos }: CalibrationReportPdfProps) {
  const page = { ...s.page, fontFamily }
  const sections = byFlight(report)
  const flights = sections.length > 1
  const who = showNames ? cupperNames(report.people) : undefined
  return (
    <Document
      title={`${report.session.title} · ${t(locale, 'report_title')}`}
      author="Wolthers & Associates"
      language={LOCALE_TAGS[locale]}
    >
      <CoverPage report={report} locale={locale} showLots={showLots} logo={logo} page={page} />
      {/* A section a flight: its lots, then how the table ranked them; then every flight's lots together. */}
      {sections.map(({ flight, lots }) => (
        <React.Fragment key={flight ?? 0}>
          {lots.map((lot) => (
            <React.Fragment key={lot.sample.id}>
              <LotPage lot={lot} flight={flight} layout={report.session.cup_layout} locale={locale} showNames={showNames} showLots={showLots} logo={logo} page={page} sessionTitle={report.session.title} who={who} labelPhotos={labelPhotos?.[lot.sample.id]} />
              {hasAttributesPage(lot, showLots) && (
                <AttributesPage lot={lot} report={report} locale={locale} showNames={showNames} showLots={showLots} everyCupper={everyCupper} logo={logo} page={page} />
              )}
            </React.Fragment>
          ))}
          {lots.length > 1 && (
            <RankingPage report={report} flight={flight} comments={!flights} locale={locale} showNames={showNames} showLots={showLots} logo={logo} page={page} />
          )}
        </React.Fragment>
      ))}
      {flights && (
        <RankingPage report={report} flight={null} overall comments locale={locale} showNames={showNames} showLots={showLots} logo={logo} page={page} />
      )}
      {hasTotals(report.standings) && <ScoresPage report={report} locale={locale} showLots={showLots} logo={logo} page={page} />}
      {hasTotals(report.standings) && cupperRows(report.people, report.standings.cuppers).length > 1 && (
        <CuppersPage report={report} locale={locale} showNames={showNames} logo={logo} page={page} />
      )}
    </Document>
  )
}
