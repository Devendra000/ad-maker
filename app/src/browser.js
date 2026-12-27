/** Photographs the stage picture by picture, with several browsers side by side. */

import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { FPS } from './ad.js'

const CHROMIUM = process.env.CHROMIUM ?? 'chromium'
const MOST_BROWSERS = 4
const TRIES_TO_START = 150
const JPEG_QUALITY = 95

/** One browser with one page, spoken to over its debugging connection. */
export class Page {
  waiting = new Map()
  count = 0

  static async open(view) {
    const page = new Page()
    page.folder = await mkdtemp(join(tmpdir(), 'ad-browser-'))
    // Containers don't allow the browser its own sandbox. It opens our stage, and websites the owner asks for.
    page.browser = spawn(CHROMIUM, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${page.folder}`, 'about:blank'], { stdio: 'ignore' })
    page.browser.on('error', (error) => (page.problem = error))
    try {
      await page.connect()
      await page.ask('Emulation.setDeviceMetricsOverride', view)
      return page
    } catch (error) {
      await page.close()
      throw error
    }
  }

  async connect() {
    for (let attempt = 0; attempt < TRIES_TO_START; attempt++) {
      if (this.problem) throw this.problem
      await wait(100)
      try {
        const [port] = (await readFile(join(this.folder, 'DevToolsActivePort'), 'utf8')).split('\n')
        const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
        const { webSocketDebuggerUrl } = pages.find(({ type }) => type === 'page')
        this.socket = new WebSocket(webSocketDebuggerUrl)
        await new Promise((resolve, reject) => {
          this.socket.onopen = resolve
          this.socket.onerror = () => reject(new Error('The browser hung up'))
        })
        this.socket.onmessage = ({ data }) => this.hear(JSON.parse(data))
        this.socket.onclose = () => this.fail(new Error('The browser stopped'))
        return
      } catch {
        // Not up yet.
      }
    }
    throw new Error('The browser didn’t start')
  }

  hear({ id, result, error }) {
    const asked = this.waiting.get(id)
    this.waiting.delete(id)
    if (error) asked?.reject(new Error(error.message))
    else asked?.resolve(result)
  }

  fail(error) {
    for (const { reject } of this.waiting.values()) reject(error)
    this.waiting.clear()
  }

  ask(method, params = {}) {
    const id = ++this.count
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async run(expression) {
    const { result, exceptionDetails } = await this.ask('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  async visit(url) {
    await this.ask('Page.navigate', { url })
    for (let attempt = 0; attempt < TRIES_TO_START; attempt++) {
      if (await this.run('document.readyState === "complete" && typeof stage === "object"')) return
      await wait(100)
    }
    throw new Error('The stage didn’t load')
  }

  async photograph() {
    const { data } = await this.ask('Page.captureScreenshot', { format: 'jpeg', quality: JPEG_QUALITY })
    return Buffer.from(data, 'base64')
  }

  async close() {
    const { browser } = this
    if (browser.exitCode === null && !browser.killed && browser.pid) {
      const gone = new Promise((resolve) => browser.once('exit', resolve))
      browser.kill('SIGKILL')
      await gone
    }
    await rm(this.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

export const pictureName = (index) => `${String(index).padStart(5, '0')}.jpg`

/** Puts one picture for every moment of `show` into `folder`. */
export async function photograph({ url, show, size: [width, height], count, folder, onProgress }) {
  const total = Math.max(1, Math.min(MOST_BROWSERS, Math.floor(cpus().length / 2)))
  let next = 0
  let done = 0
  const work = async () => {
    const page = await Page.open({ width, height, deviceScaleFactor: 1, mobile: false })
    try {
      await page.visit(url)
      await page.run(`stage.load(${JSON.stringify(show)})`)
      while (next < count) {
        const index = next++
        await page.run(`stage.seek(${index / FPS})`)
        await writeFile(join(folder, pictureName(index)), await page.photograph())
        onProgress(++done / count)
      }
    } catch (error) {
      next = count
      throw error
    } finally {
      await page.close()
    }
  }
  const results = await Promise.allSettled(Array.from({ length: total }, work))
  const failed = results.find(({ status }) => status === 'rejected')
  if (failed) throw failed.reason
}
