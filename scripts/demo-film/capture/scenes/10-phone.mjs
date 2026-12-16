// Scene 10: what a buyer sees after scanning the QR code, on a phone.
// The page is public: it needs no sign-in.
//
//   node --env-file=../../.env.local capture/scenes/10-phone.mjs

import { shootScreen } from '../shoot.mjs'
import { at, lots, run } from './_scene.mjs'

await run(async ({ page, guard }) => {
  await shootScreen(page, guard, { name: '10-phone', url: at(lots.mainstream.certificatePage), viewport: { width: 390, height: 844 }, fullPage: true })
  console.log('10-phone: taken')
})
