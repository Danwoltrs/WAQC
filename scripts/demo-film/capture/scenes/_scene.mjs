// What every scene script shares: the chosen lots and one open-and-close of the
// capture window.
//
// A scene never clicks a button that saves, sends, finalizes, marks as printed
// or deletes. If a state can only be reached by saving, the scene stops before it.

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_ORIGIN, openCapture } from '../shoot.mjs'

const here = dirname(fileURLToPath(import.meta.url))

/** @type {{ mainstream: { sampleId: string, sessionId: string, certificatePath: string, certificatePage: string }, specialty: { sampleId: string, cvaSessionId: string }, rejected: { sampleId: string }, intakeContract: string }} */
export const lots = JSON.parse(readFileSync(join(here, '../../.private/lots.json'), 'utf8'))

export const at = (path) => APP_ORIGIN + path

/** @param {(capture: Awaited<ReturnType<typeof openCapture>>) => Promise<void>} scene */
export async function run(scene) {
  const capture = await openCapture()
  try {
    await scene(capture)
  } catch (error) {
    console.error(String(error.message ?? error))
    process.exitCode = 1
  } finally {
    await capture.close()
  }
}
