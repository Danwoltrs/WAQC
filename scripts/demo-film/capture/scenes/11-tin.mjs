// Scene 11: the tin label of the mainstream lot, with its QR code.
// The route only draws: marking a label as printed is another route, never called here.
//
//   node --env-file=../../.env.local capture/scenes/11-tin.mjs

import { shootPdf } from '../shoot.mjs'
import { at, lots, run } from './_scene.mjs'

await run(async ({ context }) => {
  await shootPdf(context, { name: '11-tin', url: at(`/api/samples/${lots.mainstream.sampleId}/print-tin-sleeve`), pages: [1], expectQr: true })
  console.log('11-tin: taken')
})
