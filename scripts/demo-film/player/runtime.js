// Draws the film in the page. All timing comes from film-core (inlined above
// this script by build-player.mjs); this file only turns "what is on screen at
// time t" into DOM. window.__film is the handle the MP4 renderer drives.

/* global totalMs, locate, cameraAt, fitStage, sceneStarts */
(function () {
  const film = JSON.parse(document.getElementById('film').textContent)
  const params = new URLSearchParams(location.search)
  const renderMode = params.get('render') === '1'
  const stage = document.getElementById('stage')
  const chaptersEl = document.getElementById('chapters')
  const hint = document.getElementById('hint')
  const FRAME = { w: 1680, h: 800 }
  const PHONE = { w: 352, h: 760, left: 664, top: 20 }
  const total = totalMs(film)
  const starts = sceneStarts(film)

  const el = (tag, cls, parent) => {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (parent) parent.appendChild(node)
    return node
  }

  // One layer per scene, built once. Each holds its shots and its caption.
  const images = []
  const layers = film.scenes.map((scene) => {
    const layer = el('div', 'layer', stage)
    const shots = scene.shots.map((shot) => {
      if (shot.kind === 'card') {
        const card = el('div', 'card', layer)
        el('div', 'title', card).textContent = shot.title
        if (shot.lines && shot.lines.length) {
          el('div', 'rule', card)
          for (const line of shot.lines) el('div', 'line', card).textContent = line
        }
        return { shot, root: card }
      }
      const frame = el('div', 'frame', layer)
      if (shot.kind === 'phone') el('div', 'phone-body', frame)
      const view = el('div', 'view ' + shot.kind, frame)
      const img = el('img', '', view)
      img.alt = ''
      img.decoding = 'sync'
      img.src = shot.still
      images.push(img)
      return { shot, root: frame, view, img }
    })
    const caption = el('div', 'caption', layer)
    caption.textContent = scene.caption || ''
    return { scene, layer, shots, caption }
  })

  const chapterEls = film.chapters.map((name) => {
    const span = el('span', '', chaptersEl)
    span.textContent = name
    return span
  })

  /** Places one shot's still so that the camera rectangle fills its view. */
  function drawShot(entry, p) {
    if (!entry.view) return
    const rect = cameraAt(entry.shot, p)
    let boxW, boxH, left, top, scale
    if (entry.shot.kind === 'phone') {
      boxW = PHONE.w
      boxH = PHONE.h
      left = PHONE.left
      top = PHONE.top
      scale = boxW / rect.w
    } else {
      scale = Math.min(FRAME.w / rect.w, FRAME.h / rect.h)
      boxW = rect.w * scale
      boxH = rect.h * scale
      left = (FRAME.w - boxW) / 2
      top = (FRAME.h - boxH) / 2
    }
    const v = entry.view.style
    v.left = left + 'px'
    v.top = top + 'px'
    v.width = boxW + 'px'
    v.height = boxH + 'px'
    entry.img.style.transform = 'translate(' + -rect.x * scale + 'px,' + -rect.y * scale + 'px) scale(' + scale + ')'
  }

  function drawScene(index, shotIndex, p, opacity, captionOpacity) {
    const entry = layers[index]
    entry.layer.style.opacity = String(opacity)
    entry.layer.style.zIndex = opacity < 1 ? '2' : '1'
    entry.caption.style.opacity = String(captionOpacity)
    entry.shots.forEach((s, i) => {
      s.root.style.display = i === shotIndex ? '' : 'none'
    })
    drawShot(entry.shots[shotIndex], p)
  }

  let current = 0
  function seek(ms) {
    current = Math.min(Math.max(ms, 0), total)
    const at = locate(film, current)
    for (let i = 0; i < layers.length; i++) {
      if (i !== at.scene && i !== at.nextScene) layers[i].layer.style.opacity = '0'
    }
    // The outgoing caption leaves in the first half of the fade, the incoming
    // one arrives in the second, so two captions are never read at once.
    const out = at.nextScene === null ? 1 : Math.max(0, 1 - at.nextOpacity * 2)
    drawScene(at.scene, at.shot, at.shotP, 1, out)
    if (at.nextScene !== null) drawScene(at.nextScene, 0, 0, at.nextOpacity, Math.max(0, at.nextOpacity * 2 - 1))

    const shown = at.nextScene !== null && at.nextOpacity >= 0.5 ? at.nextScene : at.scene
    const chapter = film.scenes[shown].chapter
    chaptersEl.style.opacity = chapter === null ? '0' : '1'
    chapterEls.forEach((span, i) => span.classList.toggle('on', film.chapters[i] === chapter))
  }

  function layout() {
    const fit = fitStage(window.innerWidth, window.innerHeight, film.width, film.height)
    stage.style.left = fit.left + 'px'
    stage.style.top = fit.top + 'px'
    stage.style.transform = 'scale(' + fit.scale + ')'
  }

  let playing = false
  let wallStart = 0
  function tick(now) {
    if (!playing) return
    seek(now - wallStart)
    if (current >= total) {
      playing = false
      return
    }
    requestAnimationFrame(tick)
  }
  function play() {
    if (playing) return
    if (current >= total) current = 0
    playing = true
    wallStart = performance.now() - current
    requestAnimationFrame(tick)
  }
  function pause() {
    playing = false
  }
  function step(direction) {
    const at = locate(film, current)
    let target = at.scene + direction
    // Stepping back inside a scene first returns to its start.
    if (direction < 0 && current - starts[at.scene] > 800) target = at.scene
    target = Math.min(Math.max(target, 0), film.scenes.length - 1)
    const wasPlaying = playing
    pause()
    seek(starts[target])
    if (wasPlaying) play()
  }

  window.addEventListener('resize', layout)
  window.addEventListener('keydown', (event) => {
    if (event.key === ' ') {
      event.preventDefault()
      playing ? pause() : play()
    } else if (event.key === 'ArrowRight') {
      step(1)
    } else if (event.key === 'ArrowLeft') {
      step(-1)
    } else if (event.key === 'f' || event.key === 'F') {
      if (document.fullscreenElement) document.exitFullscreen()
      else document.documentElement.requestFullscreen().catch(() => {})
    }
  })

  const ready = Promise.all([
    document.fonts ? document.fonts.ready : Promise.resolve(),
    ...images.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())),
  ]).then(() => {
    layout()
    seek(0)
  })

  window.__film = { ready, totalMs: total, seek, play, pause }

  if (renderMode) {
    hint.remove()
  } else {
    ready.then(() => {
      play()
      setTimeout(() => hint.classList.add('gone'), 5000)
    })
  }
})()
