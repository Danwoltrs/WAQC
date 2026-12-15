import { test } from 'node:test'
import assert from 'node:assert/strict'
import { totalMs, locate, cameraAt, fitStage, validateFilm } from '../player/film-core.mjs'

const rect = (x, y, w, h) => ({ x, y, w, h })
const shot = (seconds, still = 'stills/a.png') => ({
  still, kind: 'window', seconds, from: rect(0, 0, 1600, 900), to: rect(400, 200, 800, 450),
})

/** Scene A: one 4 s shot. Scene B: 3 s then 5 s. */
const film = {
  fps: 30, width: 1920, height: 1080, fadeMs: 600,
  chapters: ['Arrive', 'Grade'],
  scenes: [
    { id: 'a', chapter: 'Arrive', caption: 'A sample arrives.', shots: [shot(4)] },
    { id: 'b', chapter: 'Grade', caption: 'It is graded.', shots: [shot(3), shot(5)] },
  ],
}
const sizes = { 'stills/a.png': { w: 3200, h: 2000 } }

/** A clean film of the real length: 31 scenes of 4 s. */
function longFilm(change = (f) => f) {
  const f = {
    ...film,
    scenes: Array.from({ length: 31 }, (_, i) => ({ id: `s${i}`, chapter: 'Arrive', caption: 'A caption.', shots: [shot(4)] })),
  }
  return change(f)
}

test('totalMs', () => {
  assert.equal(totalMs(film), 12000)
})

test('locate inside a shot', () => {
  const at = locate(film, 2000)
  assert.deepEqual([at.scene, at.shot, at.shotP, at.sceneOpacity, at.nextScene], [0, 0, 0.5, 1, null])
})

test('locate across shots', () => {
  const at = locate(film, 8000)
  assert.equal(at.scene, 1)
  assert.equal(at.shot, 1)
  assert.ok(Math.abs(at.shotP - 0.2) < 1e-9)
})

test('cross-fade at a scene boundary', () => {
  const at = locate(film, 3700)
  assert.equal(at.scene, 0)
  assert.equal(at.nextScene, 1)
  assert.ok(Math.abs(at.nextOpacity - 0.5) < 1e-9)
  assert.equal(at.sceneOpacity, 1)
})

test('no cross-fade at the end of the film', () => {
  const at = locate(film, 11900)
  assert.equal(at.nextScene, null)
  assert.equal(at.nextOpacity, 0)
})

test('clamps before 0 and after the end', () => {
  assert.deepEqual([locate(film, -5).scene, locate(film, -5).shot, locate(film, -5).shotP], [0, 0, 0])
  assert.deepEqual([locate(film, 99999).scene, locate(film, 99999).shot, locate(film, 99999).shotP], [1, 1, 1])
})

test('cameraAt eases and hits both ends', () => {
  const s = shot(4)
  assert.deepEqual(cameraAt(s, 0), s.from)
  assert.deepEqual(cameraAt(s, 1), s.to)
  assert.deepEqual(cameraAt(s, 0.5), rect(200, 100, 1200, 675))
  const early = cameraAt(s, 0.25)
  assert.ok(early.x > 0 && early.x < 100, `x at a quarter is ${early.x}`)
})

test('fitStage letterboxes', () => {
  const fit = fitStage(1280, 1024, 1920, 1080)
  assert.ok(Math.abs(fit.scale - 2 / 3) < 1e-9)
  assert.equal(fit.left, 0)
  assert.equal(fit.top, 152)
  const wide = fitStage(3840, 1080, 1920, 1080)
  assert.deepEqual([wide.scale, wide.left, wide.top], [1, 960, 0])
})

test('validate: a clean film returns []', () => {
  assert.deepEqual(validateFilm(longFilm(), sizes), [])
})

test('validate: total outside 118..130 s', () => {
  assert.match(validateFilm(film, sizes).join('\n'), /12 s.*118.*130/)
})

test('validate: the limits can be set by the film, for tests', () => {
  assert.deepEqual(validateFilm({ ...film, minSeconds: 10, maxSeconds: 14 }, sizes), [])
})

test('validate: caption over 110 characters', () => {
  const errors = validateFilm(longFilm((f) => { f.scenes[3].caption = 'x'.repeat(111); return f }), sizes)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /s3.*110/)
})

test('validate: emoji in a caption', () => {
  const errors = validateFilm(longFilm((f) => { f.scenes[0].caption = 'Approved \u{2705}'; return f }), sizes)
  assert.match(errors.join('\n'), /s0.*emoji/)
})

test('validate: camera rectangle outside its still', () => {
  const errors = validateFilm(longFilm((f) => { f.scenes[1].shots[0].to = rect(3000, 0, 800, 450); return f }), sizes)
  assert.match(errors.join('\n'), /s1.*outside/)
})

test('validate: a still that does not exist', () => {
  const errors = validateFilm(longFilm((f) => { f.scenes[2].shots[0].still = 'stills/missing.png'; return f }), sizes)
  assert.match(errors.join('\n'), /s2.*stills\/missing\.png/)
})

test('validate: chapter not in the chapters list', () => {
  const errors = validateFilm(longFilm((f) => { f.scenes[4].chapter = 'Brew'; return f }), sizes)
  assert.match(errors.join('\n'), /s4.*Brew/)
})

test('validate: a card needs a title and no still', () => {
  const ok = longFilm((f) => { f.scenes[0] = { id: 'title', chapter: null, caption: 'Hello.', shots: [{ still: null, kind: 'card', seconds: 4, title: 'Wolthers Quality Control' }] }; return f })
  assert.deepEqual(validateFilm(ok, sizes), [])
  const bad = longFilm((f) => { f.scenes[0] = { id: 'title', chapter: null, caption: 'Hello.', shots: [{ still: null, kind: 'card', seconds: 4 }] }; return f })
  assert.match(validateFilm(bad, sizes).join('\n'), /title.*title/)
})

test('validate: a shot must last', () => {
  const errors = validateFilm(longFilm((f) => { f.scenes[5].shots[0].seconds = 0; return f }), sizes)
  assert.match(errors.join('\n'), /s5.*seconds/)
})
