import React from 'react'
import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { QrWithNumber } from './qr-with-number'
import { cardSampleIdentifier } from './card-identifier'
import type { ThermalCuppingCardData } from './thermal-cupping-card'

/**
 * The slim cupping card: a table marker, one per lot. It keeps only the header
 * block of the full card (QR with the lot number, house name, contract line,
 * importer / exporter, quality, print date, "SCA CVA" on specialty lots). The
 * score grid, attributes, cupper names and Affective form are gone because
 * cuppers score on their phones. The internal lab tracking number is never
 * drawn.
 */

// A4 = 595.28 x 841.89 pt, 2 columns x 6 rows. Same safe margin as the full A4 card.
const PAGE_MARGIN = 22
const A4_HEIGHT = 841.89
const A4_ROWS = 6
const A4_COLUMNS = 2
export const LOT_CARDS_PER_A4 = A4_ROWS * A4_COLUMNS
// Small slack so floating-point rounding never spills the last row onto page 2.
const A4_CARD_HEIGHT = (A4_HEIGHT - PAGE_MARGIN * 2) / A4_ROWS - 1

const CUT_BORDER = '2pt solid #000000'

type Variant = 'a6' | 'a4'

// The QR and number are larger than on the full card (60 / 50 pt) so they read across a table.
const SIZES: Record<Variant, { qr: number; house: number; contract: number; id: number; info: number; quality: number; date: number; pad: number }> = {
  a6: { qr: 150, house: 12, contract: 16, id: 14, info: 11, quality: 13, date: 13, pad: 10 },
  a4: { qr: 100, house: 8, contract: 11, id: 10, info: 8, quality: 9, date: 9, pad: 6 },
}

const styles = StyleSheet.create({
  pageA6: { backgroundColor: '#FFFFFF', padding: '6pt' },
  pageA4: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#FFFFFF',
    padding: PAGE_MARGIN,
  },
  a4Cell: { width: `${100 / A4_COLUMNS}%`, height: A4_CARD_HEIGHT },
  card: { border: CUT_BORDER, flexDirection: 'row', height: '100%', overflow: 'hidden' },
  info: { flex: 1, flexDirection: 'column', minWidth: 0 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  right: { alignItems: 'flex-end' },
  bold: { fontWeight: 'bold' },
  muted: { color: '#333333' },
})

/**
 * Lines the contract block shows (react-pdf drops any past maxLines). Three,
 * as on the full card, on A6 and A4 alike: an A4 cell holds them even with
 * every other line filled, and the "N contracts:" summary needs the third
 * because its range line wraps beside the print date.
 */
export const CONTRACT_LINES = 3

/** One line per contract up to CONTRACT_LINES, else the "N contracts:" summary. */
export function contractLines(card: ThermalCuppingCardData): string[] {
  const all = [card.wolthers_contract_nr, ...(card.sibling_contract_nrs || [])].filter(Boolean) as string[]
  if (all.length <= CONTRACT_LINES) return all
  return [`${all.length} contracts:`, `${all[0]} - ${all[all.length - 1]}`]
}

interface LotCardDocumentProps {
  cards: ThermalCuppingCardData[]
  show_quality: boolean
  show_buyer: boolean
  show_supplier: boolean
  show_exporter: boolean
}

function LotCardFace({
  card,
  variant,
  show_quality,
  show_buyer,
  show_exporter,
}: { card: ThermalCuppingCardData; variant: Variant } & Pick<LotCardDocumentProps, 'show_quality' | 'show_buyer' | 'show_exporter'>) {
  const s = SIZES[variant]
  const contracts = contractLines(card)
  const type = card.sample_type ? card.sample_type.toUpperCase() : 'TYPE'
  const lines = variant === 'a6' ? 2 : 1
  const clip = { textOverflow: 'ellipsis' as const }
  return (
    <View style={[styles.card, { padding: s.pad }]}>
      <View style={{ width: s.qr, marginRight: s.pad }}>
        {card.lot_number ? (
          <QrWithNumber src={card.qr_code} position={card.lot_number} size={s.qr} />
        ) : (
          // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf images take no alt
          <Image src={card.qr_code} style={{ width: s.qr, height: s.qr }} />
        )}
      </View>
      <View style={styles.info}>
        <Text style={[styles.bold, clip, { maxLines: 1, fontSize: s.house }]}>WOLTHERS & ASSOCIATES</Text>
        <View style={styles.topRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.bold, clip, { maxLines: CONTRACT_LINES, fontSize: s.contract }]}>{contracts.join('\n')}</Text>
          </View>
          {card.print_date ? (
            <Text style={[styles.bold, { maxLines: 1, fontSize: s.date, marginLeft: 4, flexShrink: 0 }]}>{card.print_date}</Text>
          ) : null}
        </View>
        <Text style={[styles.bold, clip, { maxLines: 2, fontSize: s.id, marginTop: 2, marginBottom: 2 }]}>{type}: {cardSampleIdentifier(card)}</Text>
        {show_buyer && card.buyer_name ? (
          <Text style={[styles.muted, clip, { maxLines: lines, fontSize: s.info }]}>Importer: {card.buyer_name}</Text>
        ) : null}
        {show_exporter && card.exporter_name ? (
          <Text style={[styles.muted, clip, { maxLines: lines, fontSize: s.info }]}>Exporter: {card.exporter_name}</Text>
        ) : null}
        {card.sample_type === 'ss' && card.exporter_sample_number ? (
          <Text style={[styles.muted, clip, { maxLines: 1, fontSize: s.info }]}>Exp. Sample #: {card.exporter_sample_number}</Text>
        ) : null}
        <View style={{ marginTop: 'auto' }}>
          {card.is_cva ? <Text style={[styles.bold, { fontSize: s.quality }]}>SCA CVA</Text> : null}
          {show_quality && card.quality_name ? (
            <Text style={[styles.bold, clip, { maxLines: lines, fontSize: s.quality }]}>{card.quality_name}</Text>
          ) : null}
        </View>
      </View>
    </View>
  )
}

/** One A6 landscape page per lot (the thermal label stock is unchanged). */
export function LotCardThermalDocument({ cards, show_quality, show_buyer, show_exporter }: LotCardDocumentProps) {
  return (
    <Document>
      {cards.map((card, i) => (
        <Page key={i} size="A6" orientation="landscape" style={styles.pageA6}>
          <LotCardFace card={card} variant="a6" show_quality={show_quality} show_buyer={show_buyer} show_exporter={show_exporter} />
        </Page>
      ))}
    </Document>
  )
}

/** LOT_CARDS_PER_A4 lots per A4 page, in two columns, cut with the guillotine along the borders. */
export function LotCardA4Document({ cards, show_quality, show_buyer, show_exporter }: LotCardDocumentProps) {
  const pages: ThermalCuppingCardData[][] = []
  for (let i = 0; i < cards.length; i += LOT_CARDS_PER_A4) pages.push(cards.slice(i, i + LOT_CARDS_PER_A4))
  return (
    <Document>
      {pages.map((pageCards, p) => (
        <Page key={p} size="A4" style={styles.pageA4}>
          {pageCards.map((card, i) => (
            <View key={i} style={styles.a4Cell}>
              <LotCardFace card={card} variant="a4" show_quality={show_quality} show_buyer={show_buyer} show_exporter={show_exporter} />
            </View>
          ))}
        </Page>
      ))}
    </Document>
  )
}
