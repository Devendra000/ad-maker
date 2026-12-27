/** Google's Gemini, over the internet, with the owner's own key. The key stays on this computer and is never shown again. */

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AdError } from './ad.js'
import { DATA } from './store.js'

const URL_OF_GEMINI = process.env.GEMINI_URL ?? 'https://generativelanguage.googleapis.com/v1beta'
const KEY_FILE = join(DATA, 'gemini-key')
const KEY = /^[\w.-]{20,200}$/
const MODEL = /^gemini-[a-z0-9.-]+$/
/** Models that make or hear something other than text. */
const OTHER_MODELS = /image|tts|audio|live|embedding|robotics|computer|omni/
const LIST_MILLISECONDS = 8000
const WRITE_MILLISECONDS = 3 * 60 * 1000

async function savedKey() {
  try {
    return (await readFile(KEY_FILE, 'utf8')).trim()
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/** What went wrong, in words for the owner. */
export function problemOf(status, body) {
  if (status === 401 || status === 403 || body.includes('API_KEY_INVALID')) return 'Google doesn’t accept this Gemini key'
  if (status === 429) return 'Gemini’s limit is reached. Wait a while, or choose another AI'
  if (status === 404) return 'This Gemini model can’t be used with your key. Choose another one'
  if (status >= 500) return 'Gemini is too busy right now. Try again or choose another AI'
  return `Gemini couldn’t do that (${status}). Choose another model`
}

async function call(path, key, most, value) {
  let answer
  try {
    answer = await fetch(`${URL_OF_GEMINI}/${path}`, {
      method: value ? 'POST' : 'GET',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: value && JSON.stringify(value),
      signal: AbortSignal.timeout(most),
    })
  } catch (error) {
    throw new AdError('Gemini can’t be reached. Is the internet working?', { cause: error })
  }
  const body = await answer.text()
  if (!answer.ok) {
    console.error(`Gemini answered ${answer.status}: ${body.slice(0, 300)}`)
    throw new AdError(problemOf(answer.status, body))
  }
  return JSON.parse(body)
}

async function modelsFor(key) {
  const { models: all = [] } = await call('models?pageSize=1000', key, LIST_MILLISECONDS)
  return all
    .filter(({ supportedGenerationMethods: can }) => can?.includes('generateContent'))
    .map(({ name }) => name.replace('models/', ''))
    .filter((name) => MODEL.test(name) && !OTHER_MODELS.test(name))
}

/** Null without a key. */
export async function models() {
  const key = await savedKey()
  return key ? modelsFor(key) : null
}

/** Keeps the key, once Google has accepted it. */
export async function keepKey(typed) {
  const key = typeof typed === 'string' ? typed.trim() : ''
  if (!KEY.test(key)) throw new AdError('That isn’t a Gemini key')
  await modelsFor(key)
  await mkdir(DATA, { recursive: true })
  await writeFile(KEY_FILE, key, { mode: 0o600 })
}

export const forgetKey = () => rm(KEY_FILE, { force: true })

/** The answer as JSON text in the shape of `form`. */
export async function ask(model, { task, about, form }) {
  const key = await savedKey()
  if (!key) throw new AdError('Add your Gemini key first')
  if (!MODEL.test(model)) throw new AdError('There’s no such AI')
  const { candidates } = await call(`models/${model}:generateContent`, key, WRITE_MILLISECONDS, {
    systemInstruction: { parts: [{ text: task }] },
    contents: [{ role: 'user', parts: [{ text: about }] }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: form },
  })
  const text = (candidates?.[0]?.content?.parts ?? []).filter(({ thought }) => !thought).map((part) => part.text ?? '').join('')
  if (!text) throw new AdError('Gemini gave no answer. Try again or choose another AI')
  return text
}
