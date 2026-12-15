/**
 * An invented week of quality control for an invented roaster, for the demo
 * film. No figure here comes from a real client: the rows are typed by hand
 * and every total, rate, region table, reason count and the flow are computed
 * from them by the report's own aggregators, so the pages agree with
 * themselves the way a real report does.
 *
 * Certificate serials start with 9 and no reference is shaped like a real
 * contract number, which is what the film's leak scan checks.
 */
import {
  aggregateBucket,
  buildBucketSankey,
  regionTableRows,
  type PerformanceBucket,
  type PerformanceReportData,
  type PerformanceRow,
} from '@/lib/reports/performance-data'
import { ROLES, ROLE_SHORT, SECOND_IMPORTER, OTHER_SHIPPERS } from '../dictionary/pool.mjs'

const [RIO, MONTE, IPE, , CAMPO] = OTHER_SHIPPERS
const SERRA = ROLES.shipper
const KESTREL = ROLES.importer
const HARROW = SECOND_IMPORTER
/** Two smaller shippers sell through a trading desk, so the flow has a real middle column. */
const DESK = OTHER_SHIPPERS[5]
const sellerOf = (shipper: string) => (shipper === MONTE || shipper === CAMPO ? DESK : shipper)

const Q = (n: number) => `Quakers: ${n} exceeds maximum (8)`
const SEC = 'Secondary defects: 23.6 exceeds limit (21)'
const TOTAL = 'Total defects: 25.1 exceeds limit (21)'
const PRI = 'Primary defects: 2 exceeds limit (1)'
const FAULT = 'Cupping faults: 1 exceeds limit (0)'
const MOIST = 'Moisture: 12.9% exceeds maximum (12.5%)'

type Spec = {
  day: number          // December 2026
  cert: number         // 9xxxxx
  shipper: string
  importer: string
  ref: string          // the buyer's own contract reference
  region: string
  bags: number
  container?: string
  ico?: string
  violations?: string[]
}

const row = (s: Spec): PerformanceRow => ({
  approval_date: `2026-12-${String(s.day).padStart(2, '0')}T14:${String(s.cert % 60).padStart(2, '0')}:00Z`,
  certificate_number: `SAF-${s.cert}/26`,
  exporter_name: s.shipper,
  seller_name: sellerOf(s.shipper),
  importer_name: s.importer,
  client_name: ROLE_SHORT.buyer,
  importer_contract_nr: s.ref,
  roaster_name: ROLE_SHORT.buyer,
  container_nr: s.container ?? null,
  ico_marks: s.ico ?? null,
  bags: s.bags,
  mt: Math.round(s.bags * 0.06 * 10) / 10,
  is_rejected: !!s.violations,
  region: s.region,
  _violations: s.violations ?? [],
  rejection_detail: s.violations ? {
    primaryDefects: s.violations.includes(PRI) ? ['Full Black'] : [],
    secondaryDefects: s.violations.includes(SEC) ? ['Unripe/Immature', 'Broken'] : [],
    faults: s.violations.includes(FAULT) ? ['Hard (riado)'] : [],
    taints: [],
  } : null,
} as PerformanceRow)

/** Shipment samples: one certificate per container of 320 bags. */
function shipmentRows(): PerformanceRow[] {
  let cert = 900412
  let box = 118
  const lot = (day: number, shipper: string, importer: string, ref: string, region: string, ico: string, n: number, bad: Record<number, string[]> = {}) =>
    Array.from({ length: n }, (_, i): PerformanceRow => row({
      day, cert: cert++, shipper, importer, ref, region, bags: 320,
      container: `${['MSKU', 'TCLU', 'HLBU', 'MRKU'][box % 4]} 9${String(box++).padStart(2, '0')}.${String(400 + i * 37).slice(0, 3)}-${i % 10}`,
      ico, violations: bad[i],
    }))
  return [
    ...lot(7, SERRA, KESTREL, 'AF-26-0418', 'Sul de Minas', '002/9041/0118', 4),
    ...lot(7, RIO, KESTREL, 'AF-26-0421', 'Cerrado Mineiro', '002/9077/0231', 3, { 2: [MOIST] }),
    ...lot(8, MONTE, HARROW, 'AF-26-0425', 'Mogiana', '002/9102/0054', 4, { 1: [SEC, TOTAL, Q(11)], 3: [PRI, SEC, TOTAL] }),
    ...lot(8, SERRA, KESTREL, 'AF-26-0419', 'Sul de Minas', '002/9041/0119', 3),
    ...lot(9, IPE, HARROW, 'AF-26-0430', 'Matas de Minas', '002/9150/0307', 4),
    ...lot(10, CAMPO, KESTREL, 'AF-26-0433', 'Cerrado Mineiro', '002/9188/0092', 3, { 0: [FAULT, Q(9)] }),
    ...lot(11, RIO, KESTREL, 'AF-26-0422', 'Cerrado Mineiro', '002/9077/0232', 2),
  ]
}

/** Pre-shipment samples: one certificate per lot offered, before it ships. */
function preShipmentRows(): PerformanceRow[] {
  const specs: Array<[number, string, string, string, string, number, string[]?]> = [
    [7, SERRA, KESTREL, 'AF-26-0440', 'Sul de Minas', 960],
    [7, SERRA, KESTREL, 'AF-26-0441', 'Sul de Minas', 640],
    [8, RIO, KESTREL, 'AF-26-0444', 'Cerrado Mineiro', 1280],
    [8, IPE, HARROW, 'AF-26-0447', 'Matas de Minas', 640],
    [9, MONTE, HARROW, 'AF-26-0450', 'Mogiana', 960, [Q(12)]],
    [9, CAMPO, KESTREL, 'AF-26-0452', 'Cerrado Mineiro', 640],
    [10, SERRA, KESTREL, 'AF-26-0455', 'Sul de Minas', 1280],
    [10, IPE, HARROW, 'AF-26-0458', 'Matas de Minas', 320],
    [11, RIO, KESTREL, 'AF-26-0460', 'Cerrado Mineiro', 960],
  ]
  return specs.map(([day, shipper, importer, ref, region, bags, violations], i) =>
    row({ day, cert: 900380 + i, shipper, importer, ref, region, bags, violations }))
}

function bucket(rows: PerformanceRow[], metric: 'count' | 'bags', extra: Partial<PerformanceBucket>): PerformanceBucket {
  const agg = aggregateBucket(rows, metric)
  return {
    ...agg,
    rows,
    ...extra,
    ...buildBucketSankey(rows, agg.byExporter, 'roaster', regionTableRows(agg)),
  } as PerformanceBucket
}

/** Year-to-date rating: thirteen shippers, the best holding every lot, the weakest about four in five. */
function ratings() {
  const table: Array<[string, number, number, number]> = [
    [SERRA, 96, 22, 100],
    [IPE, 71, 18, 99],
    [OTHER_SHIPPERS[6], 58, 14, 98],
    [RIO, 84, 20, 96],
    [OTHER_SHIPPERS[5], 43, 11, 95],
    [OTHER_SHIPPERS[9], 37, 9, 95],
    [CAMPO, 62, 15, 94],
    [OTHER_SHIPPERS[7], 29, 8, 93],
    [OTHER_SHIPPERS[10], 24, 6, 92],
    [OTHER_SHIPPERS[3], 33, 9, 91],
    [OTHER_SHIPPERS[8], 21, 5, 86],
    [MONTE, 48, 12, 83],
    [OTHER_SHIPPERS[11], 18, 4, 78],
  ]
  return table.map(([name, total, pss, approvalRate], i) => ({ rank: i + 1, name, total, pss, ss: total - pss, approvalRate }))
}

export function inventedWeek(): PerformanceReportData {
  const rated = ratings()
  return {
    client: { id: 'alder-finch', name: ROLE_SHORT.buyer, logo_url: null, is_roaster: true, sankey_type: 'roaster', role: 'client', is_party: false },
    period: { start_date: '2026-12-07T03:00:00.000Z', end_date: '2026-12-12T03:00:00.000Z', issued_at: '2026-12-14T15:00:00.000Z' },
    origin: 'Brazil',
    // Sellers: the same record, with the trading desk standing for the two shippers it sells for.
    ratings: { shippers: rated, sellers: rated.filter((r) => r.name !== MONTE && r.name !== CAMPO).map((r, i) => ({ ...r, rank: i + 1 })), window: { start: '2026-01-01T03:00:00.000Z', end: '2026-12-12T03:00:00.000Z' } },
    pss: bucket(preShipmentRows(), 'count', {
      greenDefects: [],
      defectLoad: null,
      cuppingDefects: [],
    }),
    ss: bucket(shipmentRows(), 'bags', {
      greenDefects: [
        { name: 'Unripe/Immature', count: 412, max: 168 },
        { name: 'Broken', count: 236, max: 97 },
        { name: 'Bad Formed', count: 151, max: 64 },
        { name: 'Minor Broca', count: 58, max: 31 },
        { name: 'Full Black', count: 4, max: 2 },
      ],
      defectLoad: { avg: 24.4, max: 25.1, graded: 4 },
      cuppingDefects: [{ name: 'Hard (riado)', kind: 'fault', count: 1 }],
    }),
  }
}
