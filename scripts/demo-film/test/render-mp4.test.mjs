import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { buildPlayer } from '../player/build-player.mjs'
import { renderMp4, probe } from '../render/render-mp4.mjs'

function png(width, height) {
  const image = new PNG({ width, height })
  for (let i = 0; i < image.data.length; i += 4) {
    image.data[i] = (i / 4) % width < width / 2 ? 85 : 240
    image.data[i + 1] = 107
    image.data[i + 2] = 47
    image.data[i + 3] = 255
  }
  return PNG.sync.write(image)
}

test('a two-second film renders to a 1920x1080, 30 fps H.264 file of two seconds', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-film-render-'))
  mkdirSync(join(dir, 'stills'))
  writeFileSync(join(dir, 'stills', 'a.png'), png(1600, 1000))
  writeFileSync(join(dir, 'scenes.json'), JSON.stringify({
    fps: 30, width: 1920, height: 1080, fadeMs: 300, minSeconds: 1, maxSeconds: 5, chapters: ['Arrive'],
    scenes: [
      { id: 'card', chapter: null, caption: 'Hello.', shots: [{ still: null, kind: 'card', seconds: 1, title: 'Wolthers Quality Control' }] },
      { id: 'a', chapter: 'Arrive', caption: 'A sample arrives.', shots: [{ still: 'stills/a.png', kind: 'window', seconds: 1, from: { x: 0, y: 0, w: 1600, h: 762 }, to: { x: 400, y: 200, w: 800, h: 381 } }] },
    ],
  }))
  const html = join(dir, 'index.html')
  buildPlayer({ scenesPath: join(dir, 'scenes.json'), outPath: html })

  const out = join(dir, 'out', 'film.mp4')
  const result = await renderMp4({ html, out })
  assert.equal(result.frames, 60)
  assert.equal(result.seconds, 2)
  assert.ok(existsSync(out))
  assert.ok(statSync(out).size > 5000)

  const info = await probe(out)
  assert.equal(info.width, 1920)
  assert.equal(info.height, 1080)
  assert.equal(info.fps, 30)
  assert.equal(info.codec, 'h264')
  assert.equal(info.pixelFormat, 'yuv420p')
  assert.ok(Math.abs(info.seconds - 2) <= 0.1, `duration is ${info.seconds}`)
  rmSync(dir, { recursive: true, force: true })
})
