import React from 'react'
import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

/**
 * Calibration sample cards: A4, eight to a page (2 x 4), cut on the dashed
 * lines and set by the cups. Scanning any card opens the whole session on the
 * phone, on that lot. The sample number sits in the middle of the QR (its H
 * error correction reads through it); the lot's details stand beside it.
 * Blind cards carry the QR and the sample number only.
 */

export interface CalibrationCardData {
  position: number
  qr: string
  name: string | null
  quality: string | null
  facts: [string, string][]
}

export interface CalibrationCardsProps {
  title: string
  date: string
  blind: boolean
  cards: CalibrationCardData[]
}

const OLIVE = '#556b2f'
const INK = '#151618'
const MUTED = '#6b6f76'

const s = StyleSheet.create({
  page: { flexDirection: 'row', flexWrap: 'wrap', fontFamily: 'Helvetica', color: INK },
  card: {
    width: '50%',
    height: '25%',
    padding: 14,
    borderStyle: 'dashed',
    borderColor: '#c8c8c8',
    borderRightWidth: 0.5,
    borderBottomWidth: 0.5,
    flexDirection: 'row',
  },
  qrCol: { width: 112, alignItems: 'center' },
  scan: { fontSize: 6.5, color: MUTED, marginTop: 2, textAlign: 'center' },
  info: { flex: 1, paddingLeft: 10, justifyContent: 'space-between' },
  eyebrow: { fontSize: 7, color: OLIVE, letterSpacing: 1, textTransform: 'uppercase', fontFamily: 'Helvetica-Bold' },
  name: { fontSize: 11, fontFamily: 'Helvetica-Bold', marginTop: 2, lineHeight: 1.2 },
  quality: { fontSize: 8.5, color: OLIVE, fontFamily: 'Helvetica-Bold', marginTop: 1.5 },
  facts: { marginTop: 5 },
  row: { flexDirection: 'row', fontSize: 7.5, marginBottom: 1.2 },
  label: { width: 50, color: MUTED },
  value: { flex: 1 },
  footer: { fontSize: 6.5, color: MUTED },
  // blind
  blindCard: { alignItems: 'center', justifyContent: 'center' },
  blindSide: { paddingLeft: 16, justifyContent: 'center' },
  blindNumber: { fontSize: 64, fontFamily: 'Helvetica-Bold', lineHeight: 1 },
})

/**
 * The QR with the sample number in a white box at its centre. The box covers
 * about 7% of the code, well inside what H error correction (30%) restores,
 * and clear of the three finder squares in the corners.
 */
function QrWithNumber({ src, position, size }: { src: string; position: number; size: number }) {
  const box = Math.round(size * 0.26)
  return (
    <View style={{ width: size, height: size }}>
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
        <Text style={{ fontSize: box * (position > 9 ? 0.56 : 0.7), fontFamily: 'Helvetica-Bold', color: INK, lineHeight: 1 }}>{position}</Text>
      </View>
    </View>
  )
}

function InfoCard({ card, title, date }: { card: CalibrationCardData; title: string; date: string }) {
  return (
    <View style={s.card} wrap={false}>
      <View style={s.qrCol}>
        <QrWithNumber src={card.qr} position={card.position} size={108} />
        <Text style={s.scan}>Scan to cup · no login needed</Text>
      </View>
      <View style={s.info}>
        <View>
          <Text style={s.eyebrow}>Sample {card.position}</Text>
          {card.name && <Text style={s.name}>{card.name}</Text>}
          {card.quality && <Text style={s.quality}>{card.quality}</Text>}
          <View style={s.facts}>
            {card.facts.slice(0, 8).map(([label, value]) => (
              <View key={label} style={s.row}>
                <Text style={s.label}>{label}</Text>
                <Text style={s.value}>{value}</Text>
              </View>
            ))}
          </View>
        </View>
        <Text style={s.footer}>{title} · {date} · Wolthers & Associates</Text>
      </View>
    </View>
  )
}

function BlindCard({ card }: { card: CalibrationCardData }) {
  return (
    <View style={[s.card, s.blindCard]} wrap={false}>
      <QrWithNumber src={card.qr} position={card.position} size={132} />
      <View style={s.blindSide}>
        <Text style={s.eyebrow}>Sample</Text>
        <Text style={s.blindNumber}>{card.position}</Text>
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
          {page.map((c, k) => (blind ? <BlindCard key={`${c.position}-${k}`} card={c} /> : <InfoCard key={`${c.position}-${k}`} card={c} title={title} date={date} />))}
        </Page>
      ))}
    </Document>
  )
}
