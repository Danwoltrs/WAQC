// Scene 7: the certificate of the mainstream lot, as the app's server draws it.
//
//   node --env-file=../../.env.local capture/scenes/07-certificate.mjs

import { shootPdf } from '../shoot.mjs'
import { at, lots, run } from './_scene.mjs'

await run(async ({ context }) => {
  // The certificate prints a QR code only for a lot with a sample photo; this lot has none.
  await shootPdf(context, { name: '07-certificate', url: at(lots.mainstream.certificatePath) })
  console.log('07-certificate: taken')
})
