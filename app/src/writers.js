/** Every AI that can write a draft. Each has an id like `ollama:qwen3:8b` or `gemini:gemini-…`. */

import { AdError } from './ad.js'
import * as gemini from './gemini.js'
import * as ollama from './ollama.js'

const PLACES = { ollama, gemini }

export async function listWriters() {
  let problem = null
  const [local, online] = await Promise.all([
    ollama.models(),
    gemini.models().catch((error) => {
      if (!(error instanceof AdError)) throw error
      problem = error.message
      return []
    }),
  ])
  const writers = [
    ...local.map((model) => ({ id: `ollama:${model}`, name: `${model}, on this computer` })),
    ...(online ?? []).map((model) => ({ id: `gemini:${model}`, name: `${model}, by Google` })),
  ]
  return { writers, gemini: { hasKey: online !== null, problem } }
}

/** Finds the AI with this id, or the first one there is. Fails early, before any slow work is done. */
export async function writerWith(wanted) {
  const id = wanted || (await listWriters()).writers[0]?.id
  if (!id) throw new AdError('No AI found. Start Ollama, or add a Gemini key under “Use Gemini”')
  const [, place, model] = /^(ollama|gemini):(.{1,100})$/.exec(id) ?? []
  if (!place) throw new AdError('There’s no such AI. Choose one at the top of the page')
  return (question) => PLACES[place].ask(model, question)
}
