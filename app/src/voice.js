/** Lines spoken by the voice service. Each one is kept, so it's only spoken again when something about it changes. */

import { createHash } from 'node:crypto'
import { access, mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { post } from './post.js'

const VOICE_URL = process.env.VOICE_URL ?? 'http://127.0.0.1:8000'
/** The first line also downloads the voice, about 3 GB. */
const MOST_MILLISECONDS = 30 * 60 * 1000

export class VoiceError extends Error {}

export async function hasVoice() {
  try {
    return (await fetch(`${VOICE_URL}/health`, { signal: AbortSignal.timeout(2000) })).ok
  } catch {
    return false
  }
}

const speaking = new Map()

/** The path of the spoken line. Asking twice at once speaks it once. */
export async function speak(folder, { text, emotion, take }) {
  const name = createHash('sha256').update(JSON.stringify([text, emotion, take])).digest('hex').slice(0, 32)
  const path = join(folder, `${name}.wav`)
  try {
    await access(path)
    return path
  } catch {
    // Not spoken yet.
  }
  if (!speaking.has(path)) speaking.set(path, ask(folder, path, { text, emotion, take }).finally(() => speaking.delete(path)))
  return speaking.get(path)
}

function problemIn(body) {
  try {
    return JSON.parse(body).error
  } catch {
    return 'The voice couldn’t say that'
  }
}

async function ask(folder, path, line) {
  let answer
  try {
    answer = await post(`${VOICE_URL}/say`, line, MOST_MILLISECONDS)
  } catch (error) {
    throw new VoiceError('The voice isn’t running. Start it, or turn the voice off', { cause: error })
  }
  if (!answer.ok) throw new VoiceError(problemIn(answer.body))
  await mkdir(folder, { recursive: true })
  await writeFile(`${path}.part`, answer.body)
  await rename(`${path}.part`, path)
  return path
}
