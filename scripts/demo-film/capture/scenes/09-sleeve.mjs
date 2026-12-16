// Scene 9: the bag sleeve label of the mainstream lot, with its QR code.
// The route only draws: marking a label as printed is another route, never called here.
//
//   node --env-file=../../.env.local capture/scenes/09-sleeve.mjs

import { shootPdf } from '../shoot.mjs'
import { at, lots, run } from './_scene.mjs'

await run(async ({ context }) => {
  await shootPdf(context, { name: '09-sleeve', url: at(`/api/samples/${lots.mainstream.sampleId}/print-bag-sleeve?includeQrCode=true`), pages: [1], expectQr: true })
  console.log('09-sleeve: taken')
})
