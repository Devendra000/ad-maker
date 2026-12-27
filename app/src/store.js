/** Ads on disk: a folder each, with `ad.json`, its files, its spoken lines and the finished `video.mp4`. */

import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { AdError, cleanAd, isPicture } from './ad.js'
import { streamsOf } from './run.js'

export const DATA = process.env.DATA_DIR ?? new URL('../../data', import.meta.url).pathname
const ADS = join(DATA, 'ads')
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const FILE = /^([0-9a-f-]{36}\.[a-z0-9]{3,4}|video\.mp4)$/
const KINDS = { video: ['.mp4', '.webm', '.mov', '.mkv'], picture: ['.png', '.jpg', '.webp'], audio: ['.mp3', '.wav', '.ogg', '.m4a'] }
const MOST_BYTES = 500 * 1024 * 1024

export const isId = (id) => ID.test(id)

/** The folder of an ad. The id's form is checked, so it can't lead anywhere else. */
export function folderOf(id) {
  if (!isId(id)) throw new AdError('There’s no such ad')
  return join(ADS, id)
}

export function fileOf(id, name) {
  if (!FILE.test(name)) throw new AdError('There’s no such file')
  return join(folderOf(id), name)
}

export async function videoTime(id) {
  try {
    return Math.round((await stat(fileOf(id, 'video.mp4'))).mtimeMs)
  } catch {
    return null
  }
}

export async function load(id) {
  try {
    return cleanAd(JSON.parse(await readFile(join(folderOf(id), 'ad.json'), 'utf8')))
  } catch (error) {
    if (error.code === 'ENOENT') throw new AdError('There’s no such ad', { cause: error })
    throw error
  }
}

export async function save(id, raw) {
  const ad = cleanAd(raw)
  const path = join(folderOf(id), 'ad.json')
  const part = `${path}.${randomUUID()}`
  await writeFile(part, JSON.stringify(ad, null, 2))
  await rename(part, path)
  return ad
}

/** `onId` hears the id before the ad can be found by anyone. */
export async function create(raw, onId = () => {}) {
  const ad = cleanAd(raw)
  const id = randomUUID()
  onId(id)
  await mkdir(folderOf(id), { recursive: true })
  await save(id, ad)
  return { id, ad }
}

export const remove = (id) => rm(folderOf(id), { recursive: true, force: true })

export async function list() {
  await mkdir(ADS, { recursive: true })
  const ids = (await readdir(ADS)).filter(isId)
  const all = await Promise.all(
    ids.map(async (id) => {
      try {
        return { id, name: (await load(id)).name, changed: (await stat(join(folderOf(id), 'ad.json'))).mtimeMs, video: await videoTime(id) }
      } catch (error) {
        console.error(`The ad ${id} can’t be read`, error)
        return null
      }
    }),
  )
  return all.filter((ad) => ad !== null).sort((a, b) => b.changed - a.changed)
}

/** Keeps an uploaded picture, video or sound under a new name, once it proves to be one. */
export async function keepFile(id, name, stream) {
  await load(id)
  const ending = extname(name).toLowerCase().replace('.jpeg', '.jpg')
  const kind = Object.keys(KINDS).find((candidate) => KINDS[candidate].includes(ending))
  if (!kind) throw new AdError('Use a video (mp4, webm, mov, mkv), a picture (png, jpg, webp) or a sound (mp3, wav, ogg, m4a)')
  const kept = `${randomUUID()}${ending}`
  const path = fileOf(id, kept)
  let size = 0
  const limit = new Transform({
    transform(chunk, _, next) {
      size += chunk.length
      next(size > MOST_BYTES ? new AdError('That file is larger than 500 MB') : null, chunk)
    },
  })
  try {
    await pipeline(stream, limit, createWriteStream(path))
    const streams = await streamsOf(path).catch(() => [])
    if (!streams.includes(kind === 'audio' ? 'audio' : 'video')) throw new AdError('That file can’t be played')
  } catch (error) {
    await rm(path, { force: true })
    throw error
  }
  return { file: kept, isPicture: isPicture(kept) }
}
