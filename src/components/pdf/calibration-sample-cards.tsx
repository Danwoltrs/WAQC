import React from 'react'
import { Document, Image, Page, Path, StyleSheet, Svg, Text, View } from '@react-pdf/renderer'

/**
 * Calibration sample cards: A4, eight to a page (2 x 4), cut on the dashed
 * lines and set by the cups. Scanning any card opens the whole session on the
 * phone, on that lot. The sample number sits in the middle of the QR (its H
 * error correction reads through it).
 *
 * Each card is dressed like the head of a whisky cask: a double frame with
 * cut corners over faint staves, two hoops riveted across it (the house's name in the top one,
 * the session in the bottom one) and the lot stencilled between them: its
 * number, its name, the farm and producer, its quality stamped in a box and
 * its details on dotted leaders. Blind cards carry the QR and the number only.
 */

export interface CalibrationCardData {
  position: number
  qr: string
  name: string | null
  quality: string | null
  /** The farm (when the lot is not named after it) and the producer, under the name. */
  grower: string | null
  facts: [string, string][]
}

export interface CalibrationCardsProps {
  title: string
  date: string
  blind: boolean
  cards: CalibrationCardData[]
}

/** A4 in eight. */
const CARD_W = 595.28 / 2
const CARD_H = 841.89 / 4
/** The frame's distance from the cut line, so a rough cut still leaves it whole. */
const INSET = 9
/** The corners cut off the frame. */
const NOTCH = 7
/** Where the hoops cross, from the frame's top and bottom. */
const HOOP_TOP = 19
const HOOP_BOTTOM = 17
/** Lines beside the QR: farm and producer, the quality and the details. */
const INFO_LINES = 9
/** The name runs the card's width, above the QR: its type shrinks to keep it on one line. */
const NAME_W = CARD_W - 2 * INSET - 22 - 3
const NAME_MAX = 14
const NAME_MIN = 9
/** The QR's side, in its column. */
const QR = 92
const QR_COL = 98

const INK = '#1c2622'
/** The green of the Wolthers logo: frame, hoops, the house's name, the stamp. */
const GREEN = '#2d5a47'
const MUTED = '#66716c'
const PAPER = '#ffffff'
/** The staves, barely there behind the print. */
const STAVE = '#eaf0ed'
/** A stave's width. */
const STAVE_W = 23

const s = StyleSheet.create({
  page: { flexDirection: 'row', flexWrap: 'wrap', fontFamily: 'Times-Roman', color: INK },
  card: {
    width: CARD_W,
    height: CARD_H,
    borderStyle: 'dashed',
    borderColor: '#c8c8c8',
    borderRightWidth: 0.5,
    borderBottomWidth: 0.5,
  },
  band: {
    position: 'absolute',
    left: INSET + NOTCH,
    right: INSET + NOTCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  house: { fontSize: 6.5, fontFamily: 'Helvetica-Bold', letterSpacing: 2.2, color: GREEN },
  session: { fontSize: 6.5, fontFamily: 'Times-Italic', color: MUTED, letterSpacing: 0.3 },
  body: {
    position: 'absolute',
    left: INSET + 10,
    right: INSET + 12,
    top: INSET + HOOP_TOP + 9,
    bottom: INSET + HOOP_BOTTOM + 7,
    flexDirection: 'row',
  },
  qrCol: { width: QR_COL, alignItems: 'center', justifyContent: 'center' },
  scan: { fontSize: 7, fontFamily: 'Times-Italic', color: MUTED, marginTop: 3, textAlign: 'center' },
  info: { flex: 1, paddingLeft: 12, justifyContent: 'center' },
  // starts over the QR's left edge
  name: { fontFamily: 'Times-Bold', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 1.1, marginLeft: (QR_COL - QR) / 2, marginBottom: 6 },
  grower: { fontSize: 8.5, fontFamily: 'Times-Italic', color: MUTED, lineHeight: 1.2 },
  stamp: {
    alignSelf: 'flex-start',
    marginTop: 5,
    paddingHorizontal: 4,
    paddingTop: 1.6,
    paddingBottom: 1,
    borderWidth: 0.8,
    borderColor: GREEN,
    borderRadius: 1.5,
  },
  stampText: { fontSize: 6.5, fontFamily: 'Helvetica-Bold', letterSpacing: 1.2, color: GREEN, textTransform: 'uppercase' },
  facts: { marginTop: 6 },
  fact: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 2.2 },
  factLabel: { fontSize: 5.6, fontFamily: 'Helvetica-Bold', letterSpacing: 1, color: MUTED, textTransform: 'uppercase', paddingBottom: 1 },
  leader: { flex: 1, minWidth: 6, marginHorizontal: 2.5, marginBottom: 2.2, borderBottomWidth: 0.6, borderBottomColor: '#b3c2bb', borderStyle: 'dotted' },
  factValue: { fontSize: 8, maxWidth: '70%', textAlign: 'right', lineHeight: 1.15 },
  // blind
  blindBody: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  blindSide: { paddingLeft: 18, alignItems: 'center' },
  blindNo: { fontSize: 9, fontFamily: 'Helvetica-Bold', letterSpacing: 2.5, color: GREEN },
  blindNumber: { fontSize: 60, fontFamily: 'Times-Bold', lineHeight: 1, marginTop: 2 },
})

/** A rectangle with its corners cut, as a path. */
function notched(x: number, y: number, w: number, h: number, c: number): string {
  return `M${x + c} ${y} H${x + w - c} L${x + w} ${y + c} V${y + h - c} L${x + w - c} ${y + h} H${x + c} L${x} ${y + h - c} V${y + c} Z`
}

/**
 * The cask: paper, the double frame with cut corners, and the two hoops
 * (a heavy band over a fine one) with a rivet at each end.
 */
function Cask() {
  const x = INSET
  const y = INSET
  const w = CARD_W - 2 * INSET
  const h = CARD_H - 2 * INSET
  const hoop = (at: number, dir: 1 | -1) => {
    const left = x + 3
    const right = x + w - 3
    return (
      <>
        <Path d={`M${left} ${at} H${right}`} stroke={GREEN} strokeWidth={1.4} />
        <Path d={`M${left} ${at + dir * 2.4} H${right}`} stroke={GREEN} strokeWidth={0.45} />
        {[left + 8, right - 8].map((cx) => (
          <Path key={cx} d={`M${cx - 1.7} ${at} a1.7 1.7 0 1 0 3.4 0 a1.7 1.7 0 1 0 -3.4 0`} fill={PAPER} stroke={GREEN} strokeWidth={0.6} />
        ))}
      </>
    )
  }
  return (
    <Svg width={CARD_W} height={CARD_H} style={{ position: 'absolute', left: 0, top: 0 }}>
      <Path d={notched(x, y, w, h, NOTCH)} fill={PAPER} stroke={GREEN} strokeWidth={1.3} />
      {Array.from({ length: Math.floor((w - 6) / STAVE_W) }, (_, k) => {
        const sx = x + 3 + (w - 6 - Math.floor((w - 6) / STAVE_W - 1) * STAVE_W) / 2 + k * STAVE_W
        return <Path key={`st${k}`} d={`M${sx.toFixed(2)} ${y + 3.5} V${y + h - 3.5}`} stroke={STAVE} strokeWidth={0.6} />
      })}
      <Path d={notched(x + 3, y + 3, w - 6, h - 6, NOTCH - 1.2)} fill="none" stroke={GREEN} strokeWidth={0.45} />
      {hoop(y + HOOP_TOP, 1)}
      {hoop(y + h - HOOP_BOTTOM, -1)}
    </Svg>
  )
}

/** The house's name in the top hoop, the session and date in the bottom one. */
function Bands({ title, date }: { title: string; date: string }) {
  return (
    <>
      <View style={[s.band, { top: INSET + 3, height: HOOP_TOP - 3 }]}>
        <Text style={s.house}>WOLTHERS & ASSOCIATES</Text>
      </View>
      <View style={[s.band, { bottom: INSET + 3, height: HOOP_BOTTOM - 3 }]}>
        <Text style={s.session}>{date ? `${title} · ${date}` : title}</Text>
      </View>
    </>
  )
}

/**
 * The QR with the sample number in a white box at its centre. The box covers
 * about 7% of the code, well inside what H error correction (30%) restores,
 * and clear of the three finder squares in the corners.
 */
function QrWithNumber({ src, position, size }: { src: string; position: number; size: number }) {
  const box = Math.round(size * 0.26)
  return (
    <View style={{ width: size, height: size, backgroundColor: '#ffffff' }}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf images take no alt */}
      <Image src={src} style={{ width: size, height: size }} />
      <View
        style={{
          position: 'absolute',
          left: (size - box) / 2,
          top: (size - box) / 2,
          width: box,
          height: box,
          backgroundColor: '#ffffff',
          borderRadius: box * 0.18,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: box * (position > 9 ? 0.56 : 0.7), fontFamily: 'Times-Bold', color: INK, lineHeight: 1 }}>{position}</Text>
      </View>
    </View>
  )
}

/**
 * The name's type size: as large as one line across the card allows (Times
 * Bold capitals run about 0.7 em a letter, plus the tracking), never below
 * NAME_MIN, where a very long name takes a second line.
 */
const nameSize = (name: string) => Math.max(NAME_MIN, Math.min(NAME_MAX, (NAME_W / Math.max(1, name.length) - 0.5) / 0.7))

function InfoCard({ card, title, date }: { card: CalibrationCardData; title: string; date: string }) {
  // The details get what the grower and the quality leave; the last ones drop first.
  const facts = card.facts.slice(0, Math.max(2, INFO_LINES - (card.grower ? 1 : 0) - (card.quality ? 1 : 0)))
  return (
    <View style={s.card} wrap={false}>
      <Cask />
      <Bands title={title} date={date} />
      <View style={[s.body, { flexDirection: 'column' }]}>
        {/* the number is in the QR; the name runs from over it to the frame */}
        {card.name && <Text style={[s.name, { fontSize: nameSize(card.name) }]}>{card.name}</Text>}
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={s.qrCol}>
            <QrWithNumber src={card.qr} position={card.position} size={QR} />
            <Text style={s.scan}>Scan to cup</Text>
          </View>
          <View style={s.info}>
            {card.grower && <Text style={s.grower}>{card.grower}</Text>}
            {card.quality && (
              <View style={s.stamp}>
                <Text style={s.stampText}>{card.quality}</Text>
              </View>
            )}
            <View style={s.facts}>
              {facts.map(([label, value]) => (
                <View key={label} style={s.fact}>
                  <Text style={s.factLabel}>{label}</Text>
                  <View style={s.leader} />
                  <Text style={s.factValue}>{value}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </View>
    </View>
  )
}

function BlindCard({ card, title, date }: { card: CalibrationCardData; title: string; date: string }) {
  return (
    <View style={s.card} wrap={false}>
      <Cask />
      <Bands title={title} date={date} />
      <View style={[s.body, s.blindBody]}>
        <QrWithNumber src={card.qr} position={card.position} size={116} />
        <View style={s.blindSide}>
          <Text style={s.blindNo}>SAMPLE N°</Text>
          <Text style={s.blindNumber}>{card.position}</Text>
        </View>
      </View>
    </View>
  )
}

export function CalibrationCardsDocument({ title, date, blind, cards }: CalibrationCardsProps) {
  const pages: CalibrationCardData[][] = []
  for (let k = 0; k < cards.length; k += 8) pages.push(cards.slice(k, k + 8))
  return (
    <Document title={`${title} · sample cards`} author="Wolthers & Associates">
      {pages.map((page, idx) => (
        <Page key={idx} size="A4" style={s.page}>
          {page.map((c, k) =>
            blind ? <BlindCard key={`${c.position}-${k}`} card={c} title={title} date={date} /> : <InfoCard key={`${c.position}-${k}`} card={c} title={title} date={date} />,
          )}
        </Page>
      ))}
    </Document>
  )
}
