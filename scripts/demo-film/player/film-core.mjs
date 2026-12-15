// Timeline maths for the film. Pure: no DOM, no clock. The page (runtime.js)
// and the MP4 renderer both ask these functions what the film looks like at a
// given millisecond, so playback and the rendered file are the same film.
//
// build-player.mjs inlines this file into the page with the `export` keywords
// removed, so keep every export a plain `export function`.

/**
 * @typedef {{ x: number, y: number, w: number, h: number }} Rect
 * @typedef {{ still: string|null, kind: 'window'|'paper'|'phone'|'card', seconds: number, from?: Rect, to?: Rect, title?: string, lines?: string[] }} Shot
 * @typedef {{ id: string, chapter: string|null, caption: string, shots: Shot[] }} Scene
 * @typedef {{ fps: number, width: number, height: number, fadeMs: number, chapters: string[], scenes: Scene[], minSeconds?: number, maxSeconds?: number }} Film
 */

/** @param {Scene} scene */
export function sceneMs(scene) {
  return scene.shots.reduce((sum, shot) => sum + shot.seconds * 1000, 0)
}

/** @param {Film} film */
export function totalMs(film) {
  return film.scenes.reduce((sum, scene) => sum + sceneMs(scene), 0)
}

/** Start time of every scene, in milliseconds. @param {Film} film */
export function sceneStarts(film) {
  const starts = []
  let t = 0
  for (const scene of film.scenes) {
    starts.push(t)
    t += sceneMs(scene)
  }
  return starts
}

/**
 * What is on screen at a given time. During the last `fadeMs` of a scene the
 * next scene fades in over it.
 * @param {Film} film
 * @param {number} tMs
 */
export function locate(film, tMs) {
  const total = totalMs(film)
  const t = Math.min(Math.max(tMs, 0), total)
  const starts = sceneStarts(film)
  let scene = film.scenes.length - 1
  for (let i = 0; i < film.scenes.length; i++) {
    if (t < starts[i] + sceneMs(film.scenes[i])) {
      scene = i
      break
    }
  }
  const sceneEnd = starts[scene] + sceneMs(film.scenes[scene])

  const shots = film.scenes[scene].shots
  let shot = shots.length - 1
  let shotStart = starts[scene]
  for (let i = 0; i < shots.length; i++) {
    const ms = shots[i].seconds * 1000
    if (t < shotStart + ms || i === shots.length - 1) {
      shot = i
      break
    }
    shotStart += ms
  }
  const shotMs = shots[shot].seconds * 1000
  const shotP = shotMs > 0 ? Math.min(Math.max((t - shotStart) / shotMs, 0), 1) : 1

  const hasNext = scene < film.scenes.length - 1
  const fadeStart = sceneEnd - film.fadeMs
  const fading = hasNext && film.fadeMs > 0 && t >= fadeStart
  return {
    scene,
    shot,
    shotP,
    sceneOpacity: 1,
    nextScene: fading ? scene + 1 : null,
    nextOpacity: fading ? Math.min((t - fadeStart) / film.fadeMs, 1) : 0,
  }
}

/** @param {number} p */
export function ease(p) {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
}

/**
 * The part of the still the camera shows at progress p (0 to 1).
 * @param {Shot} shot
 * @param {number} p
 * @returns {Rect}
 */
export function cameraAt(shot, p) {
  const from = /** @type {Rect} */ (shot.from)
  const to = /** @type {Rect} */ (shot.to ?? shot.from)
  const e = ease(Math.min(Math.max(p, 0), 1))
  return {
    x: from.x + (to.x - from.x) * e,
    y: from.y + (to.y - from.y) * e,
    w: from.w + (to.w - from.w) * e,
    h: from.h + (to.h - from.h) * e,
  }
}

/** Scale and position of the stage inside a window of any shape. */
export function fitStage(viewW, viewH, stageW, stageH) {
  const scale = Math.min(viewW / stageW, viewH / stageH)
  return {
    scale,
    left: Math.round((viewW - stageW * scale) / 2),
    top: Math.round((viewH - stageH * scale) / 2),
  }
}

/**
 * Everything wrong with a film, as sentences. An empty list means it may be built.
 * @param {Film} film
 * @param {Record<string, { w: number, h: number }>} stillSizes
 * @returns {string[]}
 */
export function validateFilm(film, stillSizes) {
  const errors = []
  const seconds = totalMs(film) / 1000
  const min = film.minSeconds ?? 118
  const max = film.maxSeconds ?? 130
  if (seconds < min || seconds > max) errors.push(`the film runs ${seconds} s; it must be between ${min} and ${max} s`)

  for (const scene of film.scenes) {
    const where = `scene ${scene.id}`
    if (scene.chapter !== null && !film.chapters.includes(scene.chapter)) {
      errors.push(`${where}: chapter "${scene.chapter}" is not in the chapters list`)
    }
    if ((scene.caption ?? '').length > 110) errors.push(`${where}: caption is over 110 characters`)
    if (/\p{Emoji_Presentation}/u.test(scene.caption ?? '')) errors.push(`${where}: caption contains an emoji`)
    if (!scene.shots || scene.shots.length === 0) errors.push(`${where}: has no shots`)

    for (const [i, shot] of (scene.shots ?? []).entries()) {
      const at = `${where}, shot ${i + 1}`
      if (!(shot.seconds > 0)) errors.push(`${at}: seconds must be more than 0`)
      if (shot.kind === 'card') {
        if (!shot.title) errors.push(`${at}: a card needs a title`)
        continue
      }
      const size = shot.still ? stillSizes[shot.still] : undefined
      if (!size) {
        errors.push(`${at}: still ${shot.still} does not exist`)
        continue
      }
      for (const [label, r] of /** @type {const} */ ([['from', shot.from], ['to', shot.to ?? shot.from]])) {
        if (!r) {
          errors.push(`${at}: no "${label}" rectangle`)
        } else if (r.x < 0 || r.y < 0 || r.w <= 0 || r.h <= 0 || r.x + r.w > size.w || r.y + r.h > size.h) {
          errors.push(`${at}: "${label}" rectangle is outside its still (${size.w} x ${size.h})`)
        }
      }
    }
  }
  return errors
}
