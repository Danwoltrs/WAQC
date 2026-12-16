import React from 'react'
import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

/**
 * Calibration sample cards: A4, eight to a page (2 x 4), cut on the dashed
 * lines and set by the cups. Scanning any card opens the whole session on the
 * phone, on that lot. Blind cards carry the QR and the sample number only.
 */

export interface CalibrationCardData {
  position: number
  qr: string
  name: string | null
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
  qr: { width: 108, height: 108 },
  scan: { fontSize: 6.5, color: MUTED, marginTop: 2, textAlign: 'center' },
  info: { flex: 1, paddingLeft: 10, justifyContent: 'space-between' },
  eyebrow: { fontSize: 7, color: OLIVE, letterSpacing: 1, textTransform: 'uppercase', fontFamily: 'Helvetica-Bold' },
  number: { fontSize: 34, fontFamily: 'Helvetica-Bold', lineHeight: 1 },
  name: { fontSize: 10.5, fontFamily: 'Helvetica-Bold', marginTop: 4, marginBottom: 3 },
  row: { flexDirection: 'row', fontSize: 7.5, marginBottom: 1.2 },
  label: { width: 50, color: MUTED },
  value: { flex: 1 },
  footer: { fontSize: 6.5, color: MUTED },
  // blind
  blindCard: { alignItems: 'center', justifyContent: 'center' },
  blindQr: { width: 132, height: 132 },
  blindSide: { paddingLeft: 16, justifyContent: 'center' },
  blindNumber: { fontSize: 64, fontFamily: 'Helvetica-Bold', lineHeight: 1 },
})

function InfoCard({ card, title, date }: { card: CalibrationCardData; title: string; date: string }) {
  return (
    <View style={s.card} wrap={false}>
      <View style={s.qrCol}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf images take no alt */}
        <Image src={card.qr} style={s.qr} />
        <Text style={s.scan}>Scan to cup · no login needed</Text>
      </View>
      <View style={s.info}>
        <View>
          <Text style={s.eyebrow}>Sample</Text>
          <Text style={s.number}>{card.position}</Text>
          {card.name && <Text style={s.name}>{card.name}</Text>}
          {card.facts.slice(0, 9).map(([label, value]) => (
            <View key={label} style={s.row}>
              <Text style={s.label}>{label}</Text>
              <Text style={s.value}>{value}</Text>
            </View>
          ))}
        </View>
        <Text style={s.footer}>{title} · {date} · Wolthers & Associates</Text>
      </View>
    </View>
  )
}

function BlindCard({ card }: { card: CalibrationCardData }) {
  return (
    <View style={[s.card, s.blindCard]} wrap={false}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf images take no alt */}
      <Image src={card.qr} style={s.blindQr} />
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
