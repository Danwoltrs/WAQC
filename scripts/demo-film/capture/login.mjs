// Opens the capture window on the local app so Daniel can sign in, once.
// The sign-in is kept in .private/profile and reused by every later capture.
//
//   node --env-file=../../.env.local capture/login.mjs
//
// It closes by itself when a signed-in page has loaded, or after ten minutes.
// It reads nothing from the session and prints nothing about it.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_ORIGIN, openCapture } from './shoot.mjs'

/** True once the browser holds a Supabase session for the app. */
export async function signedIn(context, page) {
  const cookies = await context.cookies(APP_ORIGIN)
  if (cookies.some((c) => /^sb-.+-auth-token/.test(c.name))) return true
  return page
    .evaluate(() => Object.keys(localStorage).some((k) => /^sb-.+-auth-token/.test(k)))
    .catch(() => false) // the page is between two addresses
}

async function main() {
  const { context, page, close } = await openCapture({ signIn: true })
  try {
    await page.goto(APP_ORIGIN, { waitUntil: 'load' })
    console.log('The capture window is open. Sign in there; this closes by itself when you are in.')
    const deadline = Date.now() + 10 * 60_000
    while (Date.now() < deadline) {
      const onApp = page.url().startsWith(APP_ORIGIN) && !/\/(login|auth|sign-?in)/i.test(new URL(page.url()).pathname)
      if (onApp && (await signedIn(context, page))) {
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
        console.log('Signed in. The capture can start.')
        return
      }
      await page.waitForTimeout(1000)
    }
    throw new Error('nobody signed in within ten minutes')
  } finally {
    await close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(String(error.message ?? error))
    process.exit(1)
  })
}
