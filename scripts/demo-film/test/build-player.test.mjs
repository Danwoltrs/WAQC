import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { buildPlayer } from '../player/build-player.mjs'

function png(width, height) {
  const image = new PNG({ width, height })
  image.data.fill(255)
  return PNG.sync.write(image)
}

/** A tiny film on disk: one card, one still. */
function fixture(change = (f) => f) {
  const dir = mkdtempSync(join(tmpdir(), 'demo-film-build-'))
  mkdirSync(join(dir, 'stills'))
  writeFileSync(join(dir, 'stills', 'a.png'), png(1600, 1000))
  const film = change({
    fps: 30, width: 1920, height: 1080, fadeMs: 600, minSeconds: 1, maxSeconds: 10,
    chapters: ['Arrive'],
    scenes: [
      { id: 'title', chapter: null, caption: 'See https://www.wolthers.com for more.', shots: [{ still: null, kind: 'card', seconds: 1, title: 'Wolthers Quality Control' }] },
      { id: 'arrive', chapter: 'Arrive', caption: 'A sample </script> arrives.', shots: [{ still: 'stills/a.png', kind: 'window', seconds: 1, from: { x: 0, y: 0, w: 1600, h: 762 }, to: { x: 100, y: 100, w: 800, h: 381 } }] },
    ],
  })
  const scenesPath = join(dir, 'scenes.json')
  writeFileSync(scenesPath, JSON.stringify(film))
  return { dir, scenesPath, outPath: join(dir, 'index.html') }
}

test('the built page carries the film, the styles and both scripts inline', () => {
  const f = fixture()
  const result = buildPlayer(f)
  const html = readFileSync(f.outPath, 'utf8')
  assert.equal(result.seconds, 2)
  assert.match(html, /"id":"arrive"/)
  assert.match(html, /#stage\s*\{/)
  assert.match(html, /function locate\(/)
  assert.match(html, /window\.__film = /)
  assert.doesNotMatch(html, /^export /m)
  assert.doesNotMatch(html, /__CSS__|__CORE__|__RUNTIME__|__FILM_JSON__|__INTER_/)
  rmSync(f.dir, { recursive: true, force: true })
})

test('the built page needs no network', () => {
  const f = fixture()
  buildPlayer(f)
  const html = readFileSync(f.outPath, 'utf8')
  const withoutFilm = html.replace(/<script type="application\/json" id="film">[\s\S]*?<\/script>/, '')
  assert.doesNotMatch(withoutFilm, /https?:\/\//)
  assert.doesNotMatch(withoutFilm, /<link\b|<script[^>]+src=/)
  assert.match(html, /font\/ttf;base64,[A-Za-z0-9+/]{1000,}/)
  rmSync(f.dir, { recursive: true, force: true })
})

test('caption text cannot close the script that carries the film', () => {
  const f = fixture()
  buildPlayer(f)
  const html = readFileSync(f.outPath, 'utf8')
  const block = html.match(/<script type="application\/json" id="film">([\s\S]*?)<\/script>/)
  assert.ok(block)
  assert.equal(JSON.parse(block[1]).scenes[1].caption, 'A sample </script> arrives.')
  rmSync(f.dir, { recursive: true, force: true })
})

test('a film that fails validation is not built', () => {
  const f = fixture((film) => { film.scenes[1].shots[0].to = { x: 1500, y: 0, w: 800, h: 381 }; return film })
  assert.throws(() => buildPlayer(f), /outside its still/)
  assert.equal(existsSync(f.outPath), false)
  rmSync(f.dir, { recursive: true, force: true })
})

test('a still that is missing on disk is reported by name', () => {
  const f = fixture((film) => { film.scenes[1].shots[0].still = 'stills/missing.png'; return film })
  assert.throws(() => buildPlayer(f), /stills\/missing\.png/)
  rmSync(f.dir, { recursive: true, force: true })
})
