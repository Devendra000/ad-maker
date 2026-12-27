const SIZES = { tall: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] }
const KIND_NAMES = { words: 'Big words', media: 'Video or picture', points: 'Short facts', end: 'Ending' }
const PHASES = { waiting: 'Waiting for another video', voice: 'Speaking the lines', clips: 'Cutting the videos', pictures: 'Drawing the pictures', sound: 'Putting it together' }
const LETTERS_PER_SECOND = 15
const SAVE_AFTER = 500
const ASK_EVERY = 1000
const LAST_AD = 'last-ad'
const LAST_WRITER = 'last-writer'

const $ = (id) => document.getElementById(id)
const state = { id: null, ad: null, isBusy: false, time: 0, timer: null, frame: null, isPlaying: false, open: 0 }

/** Makes an element. Text is always set as text, so nothing written in an ad becomes markup. */
function make(tag, fields = {}, ...children) {
  const element = Object.assign(document.createElement(tag), fields)
  element.append(...children.filter((child) => child !== null))
  return element
}

function show(problem) {
  $('problem').hidden = !problem
  $('problem').textContent = problem ?? ''
  if (problem) $('problem').scrollIntoView({ block: 'nearest' })
}

async function ask(path, { method = 'GET', value, body } = {}) {
  let response
  try {
    response = await fetch(`/api/${path}`, { method, body: body ?? (value === undefined ? undefined : JSON.stringify(value)) })
  } catch {
    throw new Error('Ad maker isn’t running. Start it with: docker compose up -d')
  }
  if (response.headers.get('Content-Type') === 'audio/wav') return response.blob()
  const answer = await response.json()
  if (!response.ok) throw new Error(answer.error)
  return answer
}

/** Runs something that can fail, with its button off meanwhile. */
async function attempt(button, action) {
  show(null)
  const words = button?.textContent
  if (button) button.disabled = true
  try {
    await action((text) => (button.textContent = text))
  } catch (error) {
    show(error.message)
  } finally {
    if (button) Object.assign(button, { disabled: false, textContent: words })
  }
}

// ---- saving

let saving = Promise.resolve()

function changed() {
  $('saved').textContent = 'Saving'
  clearTimeout(state.timer)
  state.timer = setTimeout(() => void save(), SAVE_AFTER)
  void refresh()
}

function save() {
  clearTimeout(state.timer)
  state.timer = null
  const { id, ad } = state
  const value = structuredClone(ad)
  saving = saving.then(async () => {
    try {
      await ask(`ads/${id}`, { method: 'PUT', value })
      if (state.id === id && !state.timer) $('saved').textContent = 'Saved'
      const option = [...$('ads').options].find((candidate) => candidate.value === id)
      if (option) option.textContent = value.name || 'New ad'
    } catch (error) {
      $('saved').textContent = 'Not saved'
      show(error.message)
      throw error
    }
  })
  const result = saving
  saving = saving.catch(() => {})
  return result.catch(() => false).then((failed) => failed !== false)
}

/** Whatever is still waiting to be saved. False when that failed. */
const settle = async () => (state.timer ? save() : saving.then(() => $('saved').textContent !== 'Not saved'))

// ---- fields

function field(name, control, className = '') {
  return make('label', { className }, name, control)
}

function textField(owner, key, { long = false, most, placeholder = '' }) {
  const input = make(long ? 'textarea' : 'input', { value: owner[key], maxLength: most, placeholder })
  if (long) input.rows = 2
  input.oninput = () => {
    owner[key] = input.value
    changed()
  }
  return input
}

function choice(owner, key, choices, onChange = () => {}) {
  const select = make('select', {}, ...Object.entries(choices).map(([value, name]) => make('option', { value, textContent: name })))
  select.value = owner[key]
  select.onchange = () => {
    owner[key] = select.value
    changed()
    onChange()
  }
  return select
}

function numberField(owner, key, { least, most, step }) {
  const input = make('input', { type: 'number', min: least, max: most, step, value: owner[key] })
  input.oninput = () => {
    const value = input.valueAsNumber
    if (!Number.isFinite(value) || value < least || value > most) return
    owner[key] = value
    changed()
  }
  return input
}

function fileField(accept, onFile) {
  const input = make('input', { type: 'file', accept })
  input.onchange = () => {
    const [file] = input.files
    if (!file) return
    void attempt(null, async () => {
      $('saved').textContent = 'Uploading'
      const { file: name } = await ask(`ads/${state.id}/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file })
      onFile(name)
      changed()
      draw()
    }).then(() => {
      if ($('saved').textContent === 'Uploading') $('saved').textContent = 'Not uploaded'
    })
  }
  return input
}

// ---- the editor

function drawSettings() {
  const { ad } = state
  const speaks = make('input', { type: 'checkbox', checked: ad.speaks })
  speaks.onchange = () => {
    ad.speaks = speaks.checked
    changed()
    draw()
  }
  const colors = make('div', { className: 'row' }, ...ad.colors.map((color, index) => {
    const input = make('input', { type: 'color', value: color, ariaLabel: `Color ${index + 1}` })
    input.oninput = () => {
      ad.colors[index] = input.value
      changed()
    }
    return input
  }))
  $('settings').replaceChildren(
    make('div', { className: 'fields' },
      field('Name', textField(ad, 'name', { most: 60 }), 'wide'),
      field('Shape', choice(ad, 'size', { tall: 'Upright, 9:16', square: 'Square, 1:1', wide: 'Wide, 16:9' })),
      field('Music', choice(ad, 'music', { drums: 'Hand drums', own: 'My own file', none: 'None' }, draw)),
      ad.music === 'own' ? field(ad.musicFile ? 'Replace the music' : 'Music file', fileField('.mp3,.wav,.ogg,.m4a', (name) => (ad.musicFile = name))) : null,
      ad.speaks ? field('How the man speaks', choice(ad, 'emotion', { calm: 'Calm', warm: 'Warm', excited: 'Excited' })) : null,
      make('label', {}, speaks, 'With a voice'),
      make('div', { role: 'group', className: 'wide', ariaLabel: 'Colors of the scenes, in turn' }, make('b', { textContent: 'Colors of the scenes, in turn' }), colors),
    ),
  )
}

function drawPoints(scene) {
  const rows = scene.points.map((point, index) => {
    const remove = make('button', { type: 'button', className: 'quiet', textContent: 'Remove' })
    remove.onclick = () => {
      scene.points.splice(index, 1)
      changed()
      draw()
    }
    return make('div', { className: 'point wide' }, field(`Fact ${index + 1}`, textField(point, 'heading', { most: 90 })), field('Smaller text', textField(point, 'detail', { most: 160 })), remove)
  })
  const add = make('button', { type: 'button', textContent: 'Add a fact', disabled: scene.points.length >= 4 })
  add.onclick = () => {
    scene.points.push({ heading: '', detail: '' })
    changed()
    draw()
  }
  return [...rows, make('div', { className: 'wide' }, add)]
}

function drawMedia(scene) {
  const isVideo = scene.media && !/\.(png|jpg|webp)$/.test(scene.media)
  return [
    field(scene.media ? 'Replace the video or picture' : 'Video or picture', fileField('.mp4,.webm,.mov,.mkv,.png,.jpg,.jpeg,.webp', (name) => (scene.media = name)), 'wide'),
    field('Frame', choice(scene, 'frame', { phone: 'A phone', plain: 'None' })),
    isVideo ? field('Start at second', numberField(scene, 'from', { least: 0, most: 3600, step: 0.1 })) : null,
  ]
}

function drawVoice(scene) {
  const player = make('audio', { controls: true, hidden: true })
  const listen = make('button', { type: 'button', textContent: 'Listen' })
  const again = make('button', { type: 'button', textContent: 'Say it differently' })
  const play = (button) =>
    attempt(button, async (tell) => {
      tell('Speaking, up to a few minutes')
      const sound = await ask(`ads/${state.id}/voice`, { method: 'POST', value: { text: scene.voice, take: scene.take, emotion: state.ad.emotion } })
      URL.revokeObjectURL(player.src)
      Object.assign(player, { src: URL.createObjectURL(sound), hidden: false })
      await player.play().catch(() => {})
    })
  listen.onclick = () => void play(listen)
  again.onclick = () => {
    scene.take = (scene.take + 1) % 1000
    changed()
    void play(again)
  }
  return [field('What the voice says', textField(scene, 'voice', { long: true, most: 300, placeholder: 'Leave empty for silence' }), 'wide'), make('div', { className: 'row wide' }, listen, again, player)]
}

function drawScene(scene, index) {
  const { scenes } = state.ad
  const button = (name, spoken, isOff, action) => {
    const element = make('button', { type: 'button', textContent: name, ariaLabel: `${spoken} scene ${index + 1}`, disabled: isOff })
    element.onclick = () => {
      action()
      changed()
      draw()
    }
    return element
  }
  const swap = (other) => ([scenes[index], scenes[other]] = [scenes[other], scenes[index]])
  const element = make('li', { className: 'scene' },
    make('div', { className: 'row' },
      make('h2', { textContent: `Scene ${index + 1}` }),
      button('Up', 'Move up', index === 0, () => swap(index - 1)),
      button('Down', 'Move down', index === scenes.length - 1, () => swap(index + 1)),
      button('Remove', 'Remove', false, () => scenes.splice(index, 1)),
    ),
    make('div', { className: 'fields' },
      field('Shows', choice(scene, 'kind', KIND_NAMES, draw)),
      field('At least, in seconds', numberField(scene, 'seconds', { least: 1, most: 20, step: 0.1 })),
      field('Big text', textField(scene, 'heading', { long: true, most: 90 }), 'wide'),
      field('Smaller text', textField(scene, 'detail', { most: 160 }), 'wide'),
      ...(scene.kind === 'media' ? drawMedia(scene) : []),
      ...(scene.kind === 'points' ? drawPoints(scene) : []),
      ...(state.ad.speaks ? drawVoice(scene) : []),
    ),
  )
  element.addEventListener('focusin', () => {
    if (state.isPlaying) return
    const { start, seconds } = times()[index]
    void look(start + seconds * 0.9)
  })
  return element
}

function draw() {
  drawSettings()
  $('scenes').replaceChildren(...state.ad.scenes.map(drawScene))
  $('add').replaceChildren(...Object.entries(KIND_NAMES).map(([kind, name]) => {
    const button = make('button', { type: 'button', textContent: `Add: ${name.toLowerCase()}`, disabled: state.ad.scenes.length >= 20 })
    button.onclick = () => {
      state.ad.scenes.push({ kind, heading: '', detail: '', points: kind === 'points' ? [{ heading: '', detail: '' }] : [], media: null, frame: kind === 'media' ? 'phone' : 'plain', from: 0, seconds: 3, voice: '', take: 0 })
      changed()
      draw()
      $('scenes').lastElementChild.querySelector('textarea').focus()
    }
    return button
  }))
}

// ---- the preview

/** A guess, since the voice is only spoken when the video is made. */
function times() {
  let start = 0
  return state.ad.scenes.map((scene) => {
    const spoken = state.ad.speaks && scene.voice ? 0.7 + scene.voice.length / LETTERS_PER_SECOND : 0
    const seconds = Math.max(scene.seconds, spoken)
    const placed = { start, seconds }
    start += seconds
    return placed
  })
}

function clipOf(scene) {
  if (scene.kind !== 'media' || !scene.media) return null
  const address = `/files/${state.id}/${scene.media}`
  return /\.(png|jpg|webp)$/.test(scene.media) ? { picture: address } : { video: address }
}

let isDrawing = false
let isOutdated = false

/** Draws the preview anew, and once more if the ad changed meanwhile. */
async function refresh() {
  isOutdated = true
  if (isDrawing) return
  isDrawing = true
  try {
    while (isOutdated) {
      isOutdated = false
      const { stage } = $('stage').contentWindow
      const { ad } = state
      const [width, height] = SIZES[ad.size]
      const room = $('frame').parentElement.clientWidth
      const scale = Math.min(room / width, (innerHeight * 0.55) / height)
      Object.assign($('frame').style, { width: `${width * scale}px`, height: `${height * scale}px` })
      Object.assign($('stage').style, { width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` })
      const placed = times()
      const length = placed.reduce((sum, { seconds }) => sum + seconds, 0)
      $('time').max = Math.max(0.01, length)
      await stage.load({ size: [width, height], colors: ad.colors, scenes: ad.scenes.map((scene, index) => ({ ...scene, ...placed[index], clip: clipOf(scene) })) })
      await look(Math.min(state.time, Math.max(0, length - 0.01)))
    }
  } catch (error) {
    show(`The preview failed: ${error.message}`)
  } finally {
    isDrawing = false
  }
}

async function look(time) {
  state.time = time
  $('time').value = time
  $('clock').textContent = `${time.toFixed(1)} s`
  await $('stage').contentWindow.stage.seek(time)
}

function stop() {
  state.isPlaying = false
  $('play').textContent = 'Play'
}

async function play() {
  if (state.isPlaying) return stop()
  state.isPlaying = true
  $('play').textContent = 'Stop'
  const length = Number($('time').max)
  const from = state.time >= length - 0.1 ? 0 : state.time
  const began = performance.now()
  while (state.isPlaying) {
    const time = from + (performance.now() - began) / 1000
    await look(Math.min(time, length - 0.01))
    if (time >= length) stop()
  }
}

// ---- the video

function showState({ state: now, video }) {
  state.isBusy = now.phase in PHASES
  $('make').disabled = state.isBusy
  $('progress').hidden = !state.isBusy
  if (state.isBusy) {
    const bar = $('progress').querySelector('progress')
    if (typeof now.progress === 'number') bar.value = now.progress
    else bar.removeAttribute('value')
    $('progress').querySelector('p').textContent = `${PHASES[now.phase]}${typeof now.progress === 'number' ? `, ${Math.round(now.progress * 100)} %` : ''}`
  }
  if (now.phase === 'failed') show(`The video couldn’t be made. ${now.problem}`)
  $('result').hidden = !video || state.isBusy
  if (video && !state.isBusy) {
    const address = `/files/${state.id}/video.mp4?${video}`
    const player = $('result').querySelector('video')
    if (!player.src.includes(address)) player.src = `${address}#t=1`
    $('result').querySelector('a').href = `${address}&download`
  }
}

async function follow(id) {
  while (state.id === id) {
    const answer = await ask(`ads/${id}/video`)
    if (state.id !== id) return
    showState(answer)
    if (!state.isBusy) return
    await new Promise((resolve) => setTimeout(resolve, ASK_EVERY))
  }
}

// ---- which ad

async function open(id) {
  if (state.id && state.timer && !(await save())) return
  stop()
  const { ad, video, state: now } = await ask(`ads/${id}`)
  Object.assign(state, { id, ad, time: 0 })
  localStorage.setItem(LAST_AD, id)
  $('ads').value = id
  $('saved').textContent = ''
  show(null)
  draw()
  showState({ state: now, video })
  await refresh()
  await look(Math.min(1.5, Number($('time').max) - 0.01))
  if (state.isBusy) void follow(id).catch((error) => show(error.message))
}

async function listAds(chosen) {
  const ads = await ask('ads')
  $('ads').replaceChildren(...ads.map(({ id, name }) => make('option', { value: id, textContent: name })))
  if (ads.length === 0) return newAd()
  await open(ads.some(({ id }) => id === chosen) ? chosen : ads[0].id)
}

const EXAMPLE = {
  name: 'My first ad',
  scenes: [
    { kind: 'words', heading: 'Say what it is\nin a few words.', voice: 'Hey! Say what it is, in a few words.' },
    { kind: 'media', heading: 'Show it.', frame: 'phone', seconds: 4, voice: 'Then show it. A recording of your screen works best.' },
    { kind: 'points', heading: 'Why it’s good', points: [{ heading: 'Free', detail: 'If that’s true.' }, { heading: 'Offline', detail: 'If that’s true too.' }], voice: 'Give people two or three good reasons.' },
    { kind: 'end', heading: 'Your name', detail: 'Where people find it', voice: 'And finish with your name. Let’s go!' },
  ],
}

async function newAd() {
  const { id } = await ask('ads', { method: 'POST', value: EXAMPLE })
  await listAds(id)
}

$('ads').onchange = () => void attempt(null, () => open($('ads').value))
$('new').onclick = () => void attempt($('new'), newAd)
$('delete').onclick = () => {
  if (!confirm(`Delete “${state.ad.name}” with its files and video?`)) return
  void attempt($('delete'), async () => {
    clearTimeout(state.timer)
    state.timer = null
    await ask(`ads/${state.id}`, { method: 'DELETE' })
    state.id = null
    await listAds()
  })
}
$('write').onclick = () =>
  void attempt($('write'), async (tell) => {
    tell('Writing, about a minute')
    const { id } = await ask('write', { method: 'POST', value: { about: $('about').value, writer: $('writer').value } })
    await listAds(id)
    $('draft').open = false
  })
async function makeVideo() {
  if (!(await settle())) return
  stop()
  showState(await ask(`ads/${state.id}/video`, { method: 'POST' }))
  await follow(state.id)
}

$('make').onclick = () => void attempt(null, makeVideo)
$('site').onsubmit = (event) => {
  event.preventDefault()
  void attempt($('visit'), async (tell) => {
    tell('Looking at it and writing, 1 to 3 minutes')
    const { id } = await ask('visit', { method: 'POST', value: { name: $('site-name').value, address: $('site-address').value, writer: $('writer').value } })
    await listAds(id)
    if ($('site-video').checked) await makeVideo()
  })
}

// ---- which AI writes

function showWriter() {
  $('online').hidden = !$('writer').value.startsWith('gemini:')
  $('write').disabled = $('visit').disabled = !$('writer').value
}

async function listWriters() {
  const { voice, writers, gemini } = await ask('helpers')
  const none = make('option', { value: '', textContent: 'None found. Start Ollama, or add a Gemini key' })
  $('writer').replaceChildren(...(writers.length > 0 ? writers.map(({ id, name }) => make('option', { value: id, textContent: name })) : [none]))
  const last = localStorage.getItem(LAST_WRITER)
  if (writers.some(({ id }) => id === last)) $('writer').value = last
  $('gemini-forget').hidden = !gemini.hasKey
  $('gemini-key').placeholder = gemini.hasKey ? 'Saved. Write a new one to replace it' : ''
  showWriter()
  if (gemini.problem) show(gemini.problem)
  return voice
}

$('writer').onchange = () => {
  localStorage.setItem(LAST_WRITER, $('writer').value)
  showWriter()
}
$('gemini-form').onsubmit = (event) => {
  event.preventDefault()
  void attempt($('gemini-save'), async (tell) => {
    tell('Asking Google')
    await ask('gemini', { method: 'PUT', value: { key: $('gemini-key').value } })
    $('gemini-key').value = ''
    await listWriters()
    $('gemini').open = false
  })
}
$('gemini-forget').onclick = () =>
  void attempt($('gemini-forget'), async () => {
    await ask('gemini', { method: 'DELETE' })
    await listWriters()
  })
$('play').onclick = () => void play()
$('time').oninput = () => {
  stop()
  void look(Number($('time').value))
}
addEventListener('resize', () => state.ad && void refresh())
addEventListener('beforeunload', (event) => state.timer && event.preventDefault())

const stageReady = () => new Promise((resolve) => {
  const check = () => ($('stage').contentWindow?.stage ? resolve() : setTimeout(check, 50))
  check()
})

await stageReady()
await attempt(null, () => listAds(localStorage.getItem(LAST_AD)))
let voice = true
await attempt(null, async () => {
  voice = await listWriters()
})
if (!voice) show('The voice isn’t running. You can still make videos with the voice turned off.')
