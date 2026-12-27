/** Draws any moment of an ad. The same code makes the video and the preview, so they look the same. */
window.stage = (() => {
  const FPS = 30
  const root = document.getElementById('stage')
  const SMALLEST_HEADING = 0.35
  /** How much of the height words may take. */
  const MOST_WORDS = 0.8
  const MOST_ABOVE_PICTURE = 0.24
  let scenes = []

  const part = (time, from, length) => Math.max(0, Math.min(1, (time - from) / length))
  const slow = (x) => 1 - (1 - x) ** 3
  const spring = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2

  /** Dark letters on light grounds, light ones on dark. */
  function inkOn(color) {
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255).map((value) => (value <= 0.04 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.3 ? '#17181c' : '#fbf8f1'
  }

  function add(parent, tag, className, text) {
    const element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text
    parent.append(element)
    return element
  }

  function build(scene, color) {
    const element = add(root, 'section', `scene shows-${scene.kind}${['media', 'points'].includes(scene.kind) ? ' has-side' : ''}`)
    element.style.setProperty('--ground', color)
    element.style.setProperty('--ink', inkOn(color))
    const behind = add(element, 'div', 'behind')
    for (const [size, left, top] of [[62, -18, 66], [54, 68, -10], [40, 74, 82]]) {
      const circle = add(behind, 'div', 'circle')
      Object.assign(circle.style, { width: `calc(${size} * var(--u))`, height: `calc(${size} * var(--u))`, left: `${left}%`, top: `${top}%` })
    }
    const words = scene.heading || scene.detail ? add(element, 'div', 'words') : null
    if (scene.heading) add(words, 'h1', '', scene.heading)
    const detail = scene.detail ? add(words, 'p', 'detail', scene.detail) : null
    const points = scene.kind === 'points' && scene.points.length > 0 ? add(element, 'div', 'points') : null
    for (const { heading, detail: more } of points ? scene.points : []) {
      const point = add(points, 'div', 'point')
      add(point, 'b', '', heading)
      if (more) add(point, 'span', '', more)
    }
    const picture = scene.kind === 'media' ? add(element, 'div', `picture ${scene.frame}`) : null
    let media = null
    if (picture && scene.clip) {
      media = add(picture, scene.clip.video ? 'video' : 'img')
      if (scene.clip.video) Object.assign(media, { muted: true, preload: 'auto', playsInline: true })
      media.src = scene.clip.video ?? scene.clip.picture ?? `${scene.clip.frames}/00001.jpg`
    } else if (picture) add(picture, 'div', 'missing', 'Add a video or picture')
    return { ...scene, element, words, detail, points: points ? [...points.children] : [], picture, media }
  }

  /** Makes a long heading smaller until every word fits. */
  function fit({ element, words, picture }) {
    const heading = words?.querySelector('h1')
    if (!heading) return
    const size = parseFloat(getComputedStyle(heading).fontSize)
    let isWide = false
    const isAbove = picture && getComputedStyle(element).flexDirection === 'column'
    const most = element.clientHeight * (isAbove ? MOST_ABOVE_PICTURE : MOST_WORDS)
    // It gets the room that's left, afterwards.
    if (picture) picture.style.display = 'none'
    for (let scale = 1; scale >= SMALLEST_HEADING; scale -= 0.05) {
      heading.style.fontSize = `${size * scale}px`
      isWide = heading.scrollWidth > heading.clientWidth + 1
      if (!isWide && element.scrollHeight <= element.clientHeight + 1 && words.offsetHeight < most) break
    }
    // Only a word that's too long at the smallest size is broken.
    if (isWide) heading.style.overflowWrap = 'anywhere'
    if (picture) picture.style.display = ''
  }

  /** Gives the picture all the room the words leave, in its own shape. */
  function place({ element, words, picture, media }) {
    if (!picture || !media) return
    const shape = (media.videoWidth || media.naturalWidth) / (media.videoHeight || media.naturalHeight)
    if (!Number.isFinite(shape)) return
    const style = getComputedStyle(element)
    const isBeside = style.flexDirection === 'row'
    const frame = picture.offsetWidth - picture.clientWidth + 2 * parseFloat(getComputedStyle(picture).paddingLeft)
    const inside = { width: element.clientWidth - 2 * parseFloat(style.paddingLeft), height: element.clientHeight - 2 * parseFloat(style.paddingTop) }
    const taken = words ? (isBeside ? 0 : words.offsetHeight + parseFloat(style.rowGap)) : 0
    const width = Math.min((isBeside && words ? inside.width * 0.55 : inside.width) - frame, (inside.height - taken - frame) * shape)
    Object.assign(media.style, { width: `${width}px`, height: `${width / shape}px` })
  }

  async function load(show) {
    const [width, height] = show.size
    root.replaceChildren()
    root.className = width > height ? 'wide' : width === height ? 'square' : 'tall'
    Object.assign(root.style, { width: `${width}px`, height: `${height}px` })
    root.style.setProperty('--u', `${Math.min(width, height) / 100}px`)
    scenes = show.scenes.map((scene, index) => build(scene, show.colors[index % show.colors.length]))
    await Promise.all(['Heading', 'Body'].map((name) => document.fonts.load(`20px ${name}`, 'Aa तीन')))
    await Promise.all(scenes.map(({ media }) => media && ready(media)))
    for (const scene of scenes) {
      scene.element.style.display = 'flex'
      fit(scene)
      place(scene)
      scene.element.style.display = 'none'
    }
  }

  const ready = (media) =>
    media.tagName === 'IMG'
      ? media.decode().catch(() => {})
      : new Promise((resolve) => {
          if (media.readyState > 0) resolve()
          media.onloadedmetadata = media.onerror = resolve
        })

  function move(scene, time) {
    const { words, detail, points, picture, seconds, kind } = scene
    if (words) {
      const shown = slow(part(time, 0.05, 0.4))
      words.style.opacity = shown
      words.style.transform = kind === 'end' ? `scale(${0.9 + 0.1 * shown})` : `translateY(calc(${(1 - shown) * 5} * var(--u)))`
    }
    if (detail) detail.style.opacity = 0.86 * part(time, 0.5, 0.4)
    if (picture) {
      const shown = slow(part(time, 0, 0.5))
      picture.style.opacity = part(time, 0, 0.2)
      picture.style.transform = `translateY(calc(${(1 - shown) * 22} * var(--u))) scale(${0.97 + 0.03 * part(time, 0, seconds)})`
    }
    const apart = Math.min(1.4, (seconds * 0.6) / Math.max(1, points.length))
    points.forEach((point, index) => {
      const from = 0.25 + index * apart
      point.style.opacity = part(time, from, 0.12)
      point.style.transform = `translateX(calc(${(1 - spring(part(time, from, 0.4))) * (index % 2 ? 26 : -26)} * var(--u)))`
    })
  }

  async function showMedia({ clip, media, from = 0 }, time) {
    if (!media) return
    if (clip.frames) {
      media.src = `${clip.frames}/${String(Math.min(clip.count, Math.floor(time * FPS + 1e-6) + 1)).padStart(5, '0')}.jpg`
      await media.decode().catch(() => {})
    } else if (clip.video && Math.abs(media.currentTime - from - time) > 0.25) media.currentTime = Math.min(from + time, media.duration || 0)
  }

  /** Shows the ad at one moment, and waits until the browser has drawn it. */
  async function seek(time) {
    const last = scenes.length - 1
    let shown = null
    scenes.forEach((scene, index) => {
      const isOn = time >= scene.start - 1e-6 && (time < scene.start + scene.seconds - 1e-6 || index === last)
      scene.element.style.display = isOn ? 'flex' : 'none'
      if (!isOn) return
      shown = scene
      move(scene, time - scene.start)
    })
    if (shown) await showMedia(shown, time - shown.start)
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }

  return { load, seek }
})()
