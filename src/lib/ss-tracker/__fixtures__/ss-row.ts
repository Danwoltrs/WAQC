import type { SsRow } from '../types'

/** Test-only tracker row: one Ahold contract on one sys leg, approved on the 1st PSS, nothing asked yet. */
export function ssRow(over: Partial<SsRow> = {}): SsRow {
  return {
    rowKey: 'c:k1|leg1', contractKey: 'c:k1', shipmentId: 'leg1', pssSampleId: 'p1', laboratoryId: 'lab1',
    legIndex: 1, legCount: 1, linkedToSys: true,
    shipMonth: '2026-12', contractLabel: '43163/26',
    clientId: 'cl1', clientName: 'Ahold', clientRef: 'IR0008993-1', sellerRef: 'S-77',
    quality: 'SAG · NY 2/3 SC 17/18', shipperId: 'sh1', shipperName: 'Eisa', bags: 1020,
    containersExpected: 3, ssReceived: 0, ssRejected: 0, containerNumbers: [],
    vessel: 'Cap San Marco', etd: '2027-01-03', etdActual: false, booking: 'HLCU 8820154',
    milestone: null, milestoneAt: null, logisticsAskedOn: null, otherLegs: [],
    pss: [{ certificateNumber: 'SAG-012015/26', rejected: false, cuppedOn: '2026-12-12', decidedOn: '2026-12-13', reason: null }],
    approvedOnNth: 1,
    stuffing: null, nextStep: null,
    requests: [], nextNth: { stuffing: 1, send_ss: 1 }, events: [],
    tab: 'ask', finished: null, finishedOn: null, closedReason: null,
    stateKey: null,
    ...over,
  }
}
