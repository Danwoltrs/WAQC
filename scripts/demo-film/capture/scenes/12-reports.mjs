// Scene 12: the weekly report. Its pages are drawn from invented figures by
// reports/invented-reports.render.tsx (run that first); nothing here touches
// the app or the database. The pages still go through the same leak scan as
// every other still.
//
//   node capture/scenes/12-reports.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pdfToStills, promote } from '../../scan/leak-scan.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const RAW = join(here, '../../.private/raw')

const index = JSON.parse(readFileSync(join(RAW, 'report-pages.json'), 'utf8'))
const stills = pdfToStills(readFileSync(join(RAW, 'report-week.pdf')), 3)
const wanted = {
  '12-report-charts': index.charts,
  '12-report-rejections': index.rejections,
  '12-report-flow': index.certificates,
  '12-report-rating': index.rating,
}
for (const [name, pageNumber] of Object.entries(wanted)) {
  const still = stills[pageNumber - 1]
  if (!still) throw new Error(`${name}: the report has ${stills.length} pages, page ${pageNumber} was asked for`)
  writeFileSync(join(RAW, `${name}.txt`), still.text) // kept so the final safety pass can scan it again
  await promote(name, { png: still.png, text: still.text, expectQr: false })
  console.log(`${name}: page ${pageNumber} added`)
}
