import type { ClientSankeyType } from '@/lib/report-data'
import type { SankeyLayoutResult } from '@/lib/charts/sankey-layout'

/**
 * Draw the flow only when it says something: it has links, at least one column
 * holds two or more nodes (a chain of single nodes is one straight line), and
 * the chain is longer than two columns, except party chains which are two
 * columns by design.
 */
export function sankeyVisible(
  type: ClientSankeyType,
  columns: string[],
  layout: SankeyLayoutResult,
): boolean {
  if (layout.links.length === 0) return false
  const perColumn = new Map<number, number>()
  for (const n of layout.nodes) perColumn.set(n.column, (perColumn.get(n.column) ?? 0) + 1)
  const branches = [...perColumn.values()].some(n => n >= 2)
  return branches && (columns.length > 2 || type.startsWith('party_'))
}
