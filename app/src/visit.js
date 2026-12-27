/** Looks at a website the way a visitor with a phone would: reads it, and records it while scrolling. */

import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { AdError, FPS } from './ad.js'
import { Page, pictureName } from './browser.js'
import { ffmpeg } from './run.js'
import { fileOf } from './store.js'

const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
const PHONE_BROWSER = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const MOST_OTHER_PAGES = 2
const MOST_TRIED = 6
/** Pages with fewer letters are empty, or say that there's nothing yet. */
const FEWEST_LETTERS = 400
const RECORD_SECONDS = 6
const STILL_SECONDS = 0.8
const MOST_SCREENS = 3.2
const SETTLE_MILLISECONDS = 1200
const RETRY_MILLISECONDS = 4000
const BORING = /log-?in|sign-?(in|up)|register|account|cart|privacy|terms|cookie|contact|admin|\.(pdf|zip|jpe?g|png)$/i

/** Only web addresses. `localhost:3000` is enough. */
export function readAddress(typed) {
  if (typeof typed !== 'string' || typed.trim() === '' || typed.length > 500) throw new AdError('Write the address of the website')
  const text = typed.trim()
  let url
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${/^(localhost|[\d.]+)([:/]|$)/i.test(text) ? 'http' : 'https'}://${text}`)
  } catch {
    throw new AdError('That isn’t the address of a website')
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new AdError('The address has to start with http:// or https://')
  return url
}

/** Runs inside the website. */
function look() {
  const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim()
  const isSeen = (element) => element.checkVisibility() && element.getBoundingClientRect().width > 0
  const meta = (name) => clean(document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.content)
  const links = [...document.querySelectorAll('nav a[href], header a[href], main a[href], a[href]')].map((link) => ({ href: link.href, text: clean(link.textContent) }))
  const grounds = [...document.querySelectorAll('button, a, header, nav, [class*=btn], [class*=hero]')].filter(isSeen).map((element) => getComputedStyle(element).backgroundColor)
  return {
    title: clean(document.title),
    description: meta('description') || meta('og:description'),
    address: document.querySelector('link[rel=canonical]')?.href || meta('og:url'),
    headings: [...document.querySelectorAll('h1, h2, h3')].filter(isSeen).map((heading) => clean(heading.textContent)).filter(Boolean).slice(0, 25),
    text: clean((document.querySelector('main') ?? document.body).innerText).slice(0, 2500),
    links,
    grounds: [meta('theme-color'), ...grounds],
  }
}

/** Other pages of the same website to try: one from each part of it. */
export function pickPages(links, here) {
  const parts = new Set([here.pathname.split('/')[1]])
  const picked = []
  for (const { href } of links) {
    let url
    try {
      url = new URL(href)
    } catch {
      continue
    }
    const [, part] = url.pathname.split('/')
    if (url.origin !== here.origin || parts.has(part) || BORING.test(url.pathname)) continue
    parts.add(part)
    picked.push(url.href)
    if (picked.length === MOST_TRIED) break
  }
  return picked
}

/** The website's own color, with a darker one and near black beside it. Null when it has none. */
export function pickColors(grounds) {
  const counts = new Map()
  for (const ground of grounds) {
    const hex = /^#([0-9a-f]{6})$/i.exec(ground)
    const rgb = hex ? [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16)) : /^rgb\((\d+), (\d+), (\d+)\)$/.exec(ground)?.slice(1).map(Number)
    if (!rgb || Math.max(...rgb) - Math.min(...rgb) < 60) continue
    const key = rgb.join()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1])
  if (!most) return null
  const rgb = most[0].split(',').map(Number)
  const hex = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
  return [hex(rgb), hex(rgb.map((value) => value * 0.45)), '#17181c']
}

/** The name people can visit, unless the website only says where it runs on this computer. */
export function publicHost(...addresses) {
  for (const address of addresses) {
    try {
      const { hostname } = new URL(address)
      if (hostname.includes('.') && !/^[\d.]+$/.test(hostname) && !hostname.endsWith('.local')) return hostname.replace(/^www\./, '')
    } catch {
      // Not an address.
    }
  }
  return ''
}

/** What the owner reads when a page answers with an error, or null when it's fine. */
export function problemWith(address, status) {
  return status >= 400 ? `${address} shows an error (${status}). Open it in your browser, and try again when it works` : null
}

async function open(page, address) {
  try {
    await openOnce(page, address)
  } catch (error) {
    if (!(error instanceof AdError)) throw error
    // Websites that are being built are often just restarting.
    await wait(RETRY_MILLISECONDS)
    await openOnce(page, address)
  }
}

async function openOnce(page, address) {
  const { errorText } = await page.ask('Page.navigate', { url: address })
  if (errorText) throw new AdError(`${address} can’t be opened. Is it running? (${errorText})`)
  for (let attempt = 0; attempt < 150 && !(await page.run('document.readyState === "complete"').catch(() => false)); attempt++) await wait(200)
  await wait(SETTLE_MILLISECONDS)
  const problem = problemWith(address, await page.run('performance.getEntriesByType("navigation")[0]?.responseStatus ?? 0'))
  if (problem) throw new AdError(problem)
  // Signs of a website that's still being built, which visitors never see.
  await page.run(`document.head.append(Object.assign(document.createElement('style'), { textContent: 'nextjs-portal, vite-error-overlay, .tsqd-parent-container, #__next-build-watcher { display: none !important } ::-webkit-scrollbar { display: none }' })); true`)
}

/** Films the page while it scrolls down, and answers with the name of the video. */
async function record(page, id) {
  const folder = await mkdtemp(join(tmpdir(), 'ad-visit-'))
  try {
    const longest = PHONE.height * MOST_SCREENS
    const bottom = await page.run(`Math.min(${longest}, document.documentElement.scrollHeight - innerHeight)`)
    // Once down and up, so pictures that load late are there.
    for (let y = 0; y <= bottom; y += PHONE.height) {
      await page.run(`scrollTo({ top: ${y}, behavior: 'instant' }); true`)
      await wait(250)
    }
    await page.run(`scrollTo({ top: 0, behavior: 'instant' }); true`)
    await wait(300)
    const count = RECORD_SECONDS * FPS
    for (let index = 0; index < count; index++) {
      const part = Math.max(0, Math.min(1, (index / FPS - STILL_SECONDS) / (RECORD_SECONDS - 2 * STILL_SECONDS)))
      const eased = part * part * (3 - 2 * part)
      await page.run(`scrollTo({ top: ${Math.max(0, bottom) * eased}, behavior: 'instant' }); new Promise((done) => requestAnimationFrame(() => done(true)))`)
      await writeFile(join(folder, pictureName(index)), await page.photograph())
    }
    const name = `${randomUUID()}.mp4`
    await ffmpeg('-framerate', String(FPS), '-i', join(folder, '%05d.jpg'), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', fileOf(id, name))
    return name
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Everything the writer needs: what each page says, a recording of each, and the website's colors. */
export async function visit(id, url) {
  const page = await Page.open(PHONE)
  try {
    await page.ask('Emulation.setUserAgentOverride', { userAgent: PHONE_BROWSER })
    await page.ask('Emulation.setTouchEmulationEnabled', { enabled: true })
    const pages = []
    const add = async (address, fewest = 0) => {
      await open(page, address)
      const seen = await page.run(`(${look})()`)
      if (seen.text.length < fewest) return
      pages.push({ ...seen, address, says: seen.address, recording: await record(page, id) })
    }
    await add(url.href)
    const here = new URL(await page.run('location.href'))
    for (const address of pickPages(pages[0].links, here)) {
      if (pages.length > MOST_OTHER_PAGES) break
      try {
        await add(address, FEWEST_LETTERS)
      } catch (error) {
        console.warn(`${address} was left out`, error)
      }
    }
    return { pages, colors: pickColors(pages[0].grounds), host: publicHost(pages[0].says, url.href) }
  } finally {
    await page.close()
  }
}
