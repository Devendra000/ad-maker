/** What an ad is made of. Everything that comes from outside goes through `cleanAd` before it's used. */

export const FPS = 30
export const SIZES = { tall: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] }
export const KINDS = ['words', 'media', 'points', 'end']
export const EMOTIONS = ['calm', 'warm', 'excited']
export const MUSIC = ['none', 'drums', 'own']
const FRAMES = ['phone', 'plain']
const MOST_SCENES = 20
const MOST_POINTS = 4
const MOST_SECONDS = 20
const MOST_LETTERS = { name: 60, heading: 90, detail: 160, voice: 300 }

const MEDIA = /^[0-9a-f-]{36}\.(mp4|webm|mov|mkv|png|jpg|webp)$/
const SOUND = /^[0-9a-f-]{36}\.(mp3|wav|ogg|m4a)$/
const COLOR = /^#[0-9a-f]{6}$/i
const PICTURE = /\.(png|jpg|webp)$/
export const isPicture = (file) => PICTURE.test(file)

export class AdError extends Error {}

const isFields = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

function text(value, most, what) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new AdError(`${what} has to be text`)
  const clean = value.replace(/\r/g, '').replace(/[^\P{Cc}\n]/gu, ' ').trim()
  if ([...clean].length > most) throw new AdError(`${what} is longer than ${most} letters`)
  return clean
}

function oneOf(value, choices, fallback) {
  return choices.includes(value) ? value : fallback
}

function number(value, least, most, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : fallback
}

function file(value, pattern, what) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || !pattern.test(value)) throw new AdError(`${what} isn't a file this app knows`)
  return value
}

function cleanScene(raw, index) {
  if (!isFields(raw)) throw new AdError(`Scene ${index + 1} can't be read`)
  const what = (part) => `The ${part} of scene ${index + 1}`
  const points = Array.isArray(raw.points) ? raw.points.filter(isFields).slice(0, MOST_POINTS) : []
  return {
    kind: oneOf(raw.kind, KINDS, 'words'),
    heading: text(raw.heading, MOST_LETTERS.heading, what('heading')),
    detail: text(raw.detail, MOST_LETTERS.detail, what('smaller text')),
    points: points.map((point) => ({
      heading: text(point.heading, MOST_LETTERS.heading, what('point')),
      detail: text(point.detail, MOST_LETTERS.detail, what('point')),
    })),
    media: file(raw.media, MEDIA, what('picture or video')),
    frame: oneOf(raw.frame, FRAMES, 'plain'),
    from: number(raw.from, 0, 3600, 0),
    seconds: number(raw.seconds, 1, MOST_SECONDS, 3),
    voice: text(raw.voice, MOST_LETTERS.voice, what('voice')),
    take: Math.round(number(raw.take, 0, 999, 0)),
  }
}

export function cleanAd(raw) {
  if (!isFields(raw)) throw new AdError('This ad can’t be read')
  if (!Array.isArray(raw.scenes) || raw.scenes.length > MOST_SCENES) throw new AdError(`An ad has up to ${MOST_SCENES} scenes`)
  const colors = Array.isArray(raw.colors) ? raw.colors.filter((color) => typeof color === 'string' && COLOR.test(color)).slice(0, 4) : []
  return {
    name: text(raw.name, MOST_LETTERS.name, 'The name') || 'New ad',
    size: oneOf(raw.size, Object.keys(SIZES), 'tall'),
    colors: colors.length > 0 ? colors : ['#5a1510', '#103d33', '#1a2260'],
    speaks: raw.speaks !== false,
    emotion: oneOf(raw.emotion, EMOTIONS, 'warm'),
    music: oneOf(raw.music, MUSIC, 'drums'),
    musicFile: file(raw.musicFile, SOUND, 'The music'),
    scenes: raw.scenes.map(cleanScene),
  }
}
