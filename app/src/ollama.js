/** The AI on this computer. */

import { AdError } from './ad.js'
import { post } from './post.js'

const URL_OF_OLLAMA = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434'
const MOST_MILLISECONDS = 10 * 60 * 1000

/** The models that are downloaded, the preferred one first. None when Ollama isn't running. */
export async function models() {
  try {
    const answer = await fetch(`${URL_OF_OLLAMA}/api/tags`, { signal: AbortSignal.timeout(3000) })
    if (!answer.ok) return []
    const names = (await answer.json()).models.map(({ name }) => name)
    return names.sort((a, b) => (b === process.env.OLLAMA_MODEL) - (a === process.env.OLLAMA_MODEL))
  } catch {
    return []
  }
}

/** The answer as JSON text in the shape of `form`. */
export async function ask(model, { task, about, form }) {
  const answer = await post(
    `${URL_OF_OLLAMA}/api/chat`,
    // Not kept alive, so its memory is free again for making the voice and the video.
    { model, stream: false, think: false, format: form, keep_alive: 0, options: { temperature: 0.7, num_ctx: 8192 }, messages: [{ role: 'system', content: task }, { role: 'user', content: about }] },
    MOST_MILLISECONDS,
  )
  if (!answer.ok) {
    console.error(`Ollama answered ${answer.status}: ${answer.body.toString().slice(0, 300)}`)
    throw new AdError(`${model} couldn’t write it. Is there enough free memory? Try again or choose another AI`)
  }
  return JSON.parse(answer.body).message.content
}
