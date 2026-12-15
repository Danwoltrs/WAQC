// Renders the film page to an MP4, frame by frame: the page is moved to each
// frame's exact time, photographed, and the pictures are piped into ffmpeg.
// Slower than recording the screen, but every frame is exact and sharp, and
// the result is the same on any machine.
//
//   node render/render-mp4.mjs [--html path/to/index.html] [--out path/to/film.mp4]

import { spawn, execFile } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ffmpegPath from 'ffmpeg-static'
import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const FILM_DIR = join(here, '../../../docs/demo-film')

/**
 * @param {{ html: string, out: string, fps?: number, fromMs?: number, toMs?: number, onProgress?: (done: number, total: number) => void }} opts
 * @returns {Promise<{ frames: number, seconds: number }>}
 */
export async function renderMp4({ html, out, fps = 30, fromMs = 0, toMs, onProgress }) {
  mkdirSync(dirname(resolve(out)), { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
    await page.goto(pathToFileURL(resolve(html)).href + '?render=1')
    await page.evaluate(() => window.__film.ready)
    const total = await page.evaluate(() => window.__film.totalMs)
    const end = Math.min(toMs ?? total, total)
    const frames = Math.round(((end - fromMs) / 1000) * fps)

    const ffmpeg = spawn(/** @type {string} */ (ffmpegPath), [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', '-r', String(fps),
      resolve(out),
    ], { stdio: ['pipe', 'ignore', 'pipe'] })
    let stderr = ''
    ffmpeg.stderr.on('data', (chunk) => (stderr += chunk))
    const finished = new Promise((ok, fail) => {
      ffmpeg.on('error', fail)
      ffmpeg.on('close', (code) => (code === 0 ? ok(undefined) : fail(new Error(`ffmpeg exited ${code}: ${stderr}`))))
    })

    for (let i = 0; i < frames; i++) {
      await page.evaluate((ms) => window.__film.seek(ms), fromMs + (i * 1000) / fps)
      const frame = await page.screenshot({ type: 'png' })
      if (!ffmpeg.stdin.write(frame)) await new Promise((r) => ffmpeg.stdin.once('drain', r))
      if (onProgress && (i + 1) % 150 === 0) onProgress(i + 1, frames)
    }
    ffmpeg.stdin.end()
    await finished
    return { frames, seconds: frames / fps }
  } finally {
    await browser.close()
  }
}

/**
 * What a video file actually is, read from ffmpeg's own description of it.
 * @param {string} file
 * @returns {Promise<{ width: number, height: number, fps: number, codec: string, pixelFormat: string, seconds: number }>}
 */
export function probe(file) {
  return new Promise((ok, fail) => {
    // ffmpeg exits non-zero when given no output file; its description is on stderr either way.
    execFile(/** @type {string} */ (ffmpegPath), ['-hide_banner', '-i', resolve(file)], (_error, _stdout, stderr) => {
      const duration = stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/)
      const video = stderr.match(/Video: (\w+)[^\n]*?, (\w+)[^\n]*?, (\d+)x(\d+)[^\n]*?, ([\d.]+) fps/)
      if (!duration || !video) return fail(new Error(`could not read ${file}:\n${stderr}`))
      ok({
        codec: video[1],
        pixelFormat: video[2],
        width: Number(video[3]),
        height: Number(video[4]),
        fps: Number(video[5]),
        seconds: Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]),
      })
    })
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(name)
    return i > -1 ? process.argv[i + 1] : undefined
  }
  const html = arg('--html') ?? join(FILM_DIR, 'index.html')
  const out = arg('--out') ?? join(FILM_DIR, 'out', 'wolthers-qc-film.mp4')
  const result = await renderMp4({ html, out, onProgress: (done, total) => console.log(`${done} / ${total} frames`) })
  const info = await probe(out)
  console.log(`wrote ${out}: ${result.frames} frames, ${info.seconds} s, ${info.width}x${info.height}, ${info.fps} fps, ${info.codec}`)
}
