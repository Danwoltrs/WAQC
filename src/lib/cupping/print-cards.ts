import type { ThermalCuppingCardData } from '@/components/pdf/thermal-cupping-card'
import { sortCardsByTable, type CardTable } from './card-table'
import { expandCvaCards, type CardRoster } from './cva-cards'

/**
 * What the print dialog prints. By default one slim card per lot, in table
 * order. With paper forms ticked, today's full cards: the commodity grid once
 * per lot and one Affective form per cupper per specialty lot. Every card
 * carries the lot link QR and the lot number either way.
 */
export function planCardPrint(
  cards: ThermalCuppingCardData[],
  tables: Map<string, CardTable>,
  roster: CardRoster,
  opts: { paperForms: boolean; blankCopies: number },
): { layout: 'lot' | 'paper'; cards: ThermalCuppingCardData[] } {
  const sorted = sortCardsByTable(cards, tables)
  if (!opts.paperForms) return { layout: 'lot', cards: sorted }
  return { layout: 'paper', cards: expandCvaCards(sorted, roster, { blankCopies: opts.blankCopies }) }
}
