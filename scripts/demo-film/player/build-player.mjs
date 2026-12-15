// Builds the self-playing page: one HTML file with the film data, the styles,
// the fonts and the scripts inside it, next to its stills folder. It opens by
// double-click (file://), needs no network, and is what the MP4 is rendered from.
//
//   node player/build-player.mjs [--scenes path/to/scenes.json] [--out path/to/index.html]

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { validateFilm, totalMs } from './film-core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const FILM_DIR = join(here, '../../../docs/demo-film')
const FONT_DIR = join(here, '../../../test/fonts/inter')

/**
 * @param {{ scenesPath?: string, outPath?: string }} [opts]
 * @returns {{ outPath: string, seconds: number, stills: number }}
 */
export function buildPlayer(opts = {}) {
  const scenesPath = resolve(opts.scenesPath ?? join(FILM_DIR, 'scenes.json'))
  const outPath = resolve(opts.outPath ?? join(FILM_DIR, 'index.html'))
  const base = dirname(scenesPath)
  const film = JSON.parse(readFileSync(scenesPath, 'utf8'))

  /** @type {Record<string, { w: number, h: number }>} */
  const sizes = {}
  for (const scene of film.scenes) {
    for (const shot of scene.shots ?? []) {
      if (!shot.still || sizes[shot.still]) continue
      const file = join(base, shot.still)
      if (!existsSync(file)) continue // validateFilm reports it by name
      const png = PNG.sync.read(readFileSync(file))
      sizes[shot.still] = { w: png.width, h: png.height }
    }
  }

  const errors = validateFilm(film, sizes)
  if (errors.length) throw new Error(`the film cannot be built:\n  ${errors.join('\n  ')}`)

  const font = (weight) => readFileSync(join(FONT_DIR, `Inter-${weight}.ttf`)).toString('base64')
  const css = readFileSync(join(here, 'film.css'), 'utf8')
    .replace('__INTER_400__', () => font(400))
    .replace('__INTER_600__', () => font(600))
  const core = readFileSync(join(here, 'film-core.mjs'), 'utf8').replace(/^export /gm, '')
  const runtime = readFileSync(join(here, 'runtime.js'), 'utf8')
  // "<" is escaped so no caption can close the script element that carries it.
  const json = JSON.stringify(film).replace(/</g, '\\u003c')

  const html = readFileSync(join(here, 'template.html'), 'utf8')
    .replace('/*__CSS__*/', () => css)
    .replace('__FILM_JSON__', () => json)
    .replace('/*__CORE__*/', () => core)
    .replace('/*__RUNTIME__*/', () => runtime)

  writeFileSync(outPath, html)
  return { outPath, seconds: totalMs(film) / 1000, stills: Object.keys(sizes).length }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(name)
    return i > -1 ? process.argv[i + 1] : undefined
  }
  try {
    const result = buildPlayer({ scenesPath: arg('--scenes'), outPath: arg('--out') })
    console.log(`built ${result.outPath}: ${result.seconds} s, ${result.stills} stills`)
  } catch (error) {
    console.error(String(error.message ?? error))
    process.exit(1)
  }
}
