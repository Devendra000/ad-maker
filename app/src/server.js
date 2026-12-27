import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { AdError, cleanAd } from './ad.js'
import { forgetKey, keepKey } from './gemini.js'
import { CLIPS, isBusy, start, stateOf } from './render.js'
import { create, fileOf, folderOf, keepFile, list, load, remove, save, videoTime } from './store.js'
import { readAddress, visit } from './visit.js'
import { hasVoice, speak, VoiceError } from './voice.js'
import { write, writeAbout } from './writer.js'
import { listWriters, writerWith } from './writers.js'

const PORT = Number(process.env.PORT ?? 3050)
const APP = new URL('..', import.meta.url).pathname
const HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`]
const MOST_JSON = 256 * 1024
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' }

async function json(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MOST_JSON) throw new AdError('That’s too much text')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString() || 'null')
  } catch {
    throw new AdError('That can’t be read')
  }
}

function answer(response, value, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(value))
}

/** Sends a file, or the part of it a video player asks for. */
async function send(request, response, path, headers = {}) {
  let size
  try {
    const found = await stat(path)
    if (!found.isFile()) throw new AdError('Not found')
    size = found.size
  } catch {
    return answer(response, { error: 'Not found' }, 404)
  }
  const all = { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', ...headers }
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '')
  let from = 0
  let to = size - 1
  if (range && (range[1] || range[2])) {
    from = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    to = range[1] && range[2] ? Math.min(to, Number(range[2])) : to
    if (from > to) return void response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
    all['Content-Range'] = `bytes ${from}-${to}/${size}`
  }
  response.writeHead(all['Content-Range'] ? 206 : 200, { ...all, 'Content-Length': size === 0 ? 0 : to - from + 1 })
  if (size === 0) return void response.end()
  await pipeline(createReadStream(path, { start: from, end: to }), response)
}

/** A path inside `folder`, whatever the address tries. */
function within(folder, path) {
  const full = normalize(join(folder, path))
  if (!full.startsWith(folder.endsWith(sep) ? folder : folder + sep)) throw new AdError('Not found')
  return full
}

/** Ads whose website is still being looked at. They aren't listed yet, so nobody opens or deletes half an ad. */
const unfinished = new Set()

/** A new ad about a website. Nothing stays behind when it doesn't work out. */
async function adAbout({ name, address, writer }) {
  const url = readAddress(address)
  const ask = await writerWith(writer)
  const { id, ad } = await create({ name, scenes: [] }, (made) => unfinished.add(made))
  try {
    const site = await visit(id, url)
    const named = typeof name === 'string' && name.trim() ? ad.name : site.pages[0].title.split(/\s*[|:–—]\s*|\s-\s/)[0].slice(0, 60) || url.hostname
    return { id, ad: await save(id, await writeAbout(ask, named, site)) }
  } catch (error) {
    await remove(id)
    throw error
  } finally {
    unfinished.delete(id)
  }
}

async function api(request, response, url) {
  const [, , kind, id, part] = url.pathname.split('/')
  const route = `${request.method} ${kind}${id ? '/:id' : ''}${part ? `/${part}` : ''}`
  switch (route) {
    case 'GET health':
      return answer(response, { ok: true })
    case 'GET helpers': {
      const [voice, writers] = await Promise.all([hasVoice(), listWriters()])
      return answer(response, { voice, ...writers })
    }
    case 'PUT gemini':
      await keepKey((await json(request))?.key)
      return answer(response, { ok: true })
    case 'DELETE gemini':
      await forgetKey()
      return answer(response, { ok: true })
    case 'POST write': {
      const { about, writer } = (await json(request)) ?? {}
      return answer(response, await create(await write(await writerWith(writer), about)), 201)
    }
    case 'POST visit':
      return answer(response, await adAbout((await json(request)) ?? {}), 201)
    case 'GET ads':
      return answer(response, (await list()).filter(({ id: listed }) => !unfinished.has(listed)))
    case 'POST ads':
      return answer(response, await create(await json(request)), 201)
    case 'GET ads/:id':
      return answer(response, { id, ad: await load(id), video: await videoTime(id), state: stateOf(id) })
    case 'PUT ads/:id':
      await load(id)
      return answer(response, { ad: await save(id, await json(request)) })
    case 'DELETE ads/:id':
      if (isBusy(id) || unfinished.has(id)) throw new AdError('Wait until it’s finished')
      await remove(id)
      return answer(response, { ok: true })
    case 'POST ads/:id/files':
      return answer(response, await keepFile(id, url.searchParams.get('name') ?? '', request), 201)
    case 'POST ads/:id/voice': {
      await load(id)
      const raw = await json(request)
      const ad = cleanAd({ emotion: raw?.emotion, scenes: [{ voice: raw?.text, take: raw?.take }] })
      const [{ voice: text, take }] = ad.scenes
      if (!text) throw new AdError('Write what the voice should say first')
      return await send(request, response, await speak(join(folderOf(id), 'voice'), { text, emotion: ad.emotion, take }))
    }
    case 'POST ads/:id/video':
      await load(id)
      start(id)
      return answer(response, { state: stateOf(id) }, 202)
    case 'GET ads/:id/video':
      return answer(response, { state: stateOf(id), video: await videoTime(id) })
    default:
      return answer(response, { error: 'Not found' }, 404)
  }
}

async function handle(request, response) {
  // Without a login, other websites must not be able to use this server through your browser.
  const { host, origin } = request.headers
  if (!HOSTS.includes(host) || (origin && !HOSTS.some((known) => origin === `http://${known}`))) return answer(response, { error: 'Open this at http://localhost:3050' }, 403)
  const url = new URL(request.url, `http://${host}`)
  const path = decodeURIComponent(url.pathname)
  if (path.startsWith('/api/')) return api(request, response, url)
  if (request.method !== 'GET' && request.method !== 'HEAD') return answer(response, { error: 'Not found' }, 404)
  const [, top, ...rest] = path.split('/')
  if (top === 'files') {
    const isDownload = url.searchParams.has('download')
    return send(request, response, fileOf(rest[0], rest[1] ?? ''), isDownload ? { 'Content-Disposition': 'attachment; filename="ad.mp4"' } : {})
  }
  if (top === 'clips') return send(request, response, within(CLIPS, rest.join('/')))
  if (['stage', 'fonts'].includes(top)) return send(request, response, within(join(APP, top), rest.join('/')))
  return send(request, response, within(join(APP, 'web'), path === '/' ? 'index.html' : path))
}

export const server = createServer((request, response) => {
  handle(request, response).catch((error) => {
    const isKnown = error instanceof AdError || error instanceof VoiceError
    if (!isKnown && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(error)
    if (response.headersSent) return response.destroy()
    answer(response, { error: isKnown ? error.message : 'Something went wrong. Look at the log with: docker compose logs app' }, isKnown ? 400 : 500)
  })
})
// Speaking a line can take minutes.
server.requestTimeout = 0
// Only this computer can open it. There is no login.
server.listen(PORT, '127.0.0.1')
