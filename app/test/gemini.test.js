import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, before, test } from 'node:test'

const GOOD_KEY = 'fake-key-for-tests-only-1234'
const asked = []
/** Answers like Google's server. */
const google = createServer(async (request, response) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  asked.push({ url: request.url, body: chunks.length ? JSON.parse(Buffer.concat(chunks)) : null })
  const reply = (status, value) => response.writeHead(status).end(JSON.stringify(value))
  if (request.headers['x-goog-api-key'] !== GOOD_KEY) return reply(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } })
  if (request.url.startsWith('/models?')) {
    const can = ['generateContent']
    return reply(200, { models: [{ name: 'models/gemini-one-flash', supportedGenerationMethods: can }, { name: 'models/gemini-one-image', supportedGenerationMethods: can }, { name: 'models/gemini-embedding', supportedGenerationMethods: ['embedContent'] }] })
  }
  if (request.url.includes('gemini-busy')) return reply(429, {})
  reply(200, { candidates: [{ content: { parts: [{ text: 'Hmm', thought: true }, { text: '{"name":' }, { text: '"Tea"}' }] } }] })
})
let gemini
let writers
let folder

before(async () => {
  await new Promise((resolve) => google.listen(0, '127.0.0.1', resolve))
  folder = await mkdtemp(join(tmpdir(), 'ad-gemini-'))
  process.env.DATA_DIR = folder
  process.env.GEMINI_URL = `http://127.0.0.1:${google.address().port}`
  process.env.OLLAMA_URL = 'http://127.0.0.1:1'
  gemini = await import('../src/gemini.js')
  writers = await import('../src/writers.js')
})
afterEach(() => gemini.forgetKey())
after(async () => {
  google.close()
  await rm(folder, { recursive: true, force: true })
})

test('offers only the models that write, once there is a key', async () => {
  assert.deepEqual(await writers.listWriters(), { writers: [], gemini: { hasKey: false, problem: null } })
  await gemini.keepKey(` ${GOOD_KEY} `)
  const { writers: found, gemini: state } = await writers.listWriters()
  assert.deepEqual([found.map(({ id }) => id), state.hasKey], [['gemini:gemini-one-flash'], true])
})

test('keeps the key where only its owner can read it', async () => {
  await gemini.keepKey(GOOD_KEY)
  assert.equal((await stat(join(folder, 'gemini-key'))).mode & 0o777, 0o600)
})

test('does not keep a key that Google refuses', async () => {
  await assert.rejects(gemini.keepKey('another-fake-key-that-is-wrong'), /doesn’t accept/)
  assert.equal(await gemini.models(), null)
})

test('asks for the shape of an ad and leaves out what the model only thought', async () => {
  await gemini.keepKey(GOOD_KEY)
  const form = { type: 'object' }
  assert.equal(await (await writers.writerWith('gemini:gemini-one-flash'))({ task: 'Write', about: 'Tea', form }), '{"name":"Tea"}')
  const { url, body } = asked.at(-1)
  assert.equal(url, '/models/gemini-one-flash:generateContent')
  assert.deepEqual(body.generationConfig, { responseMimeType: 'application/json', responseJsonSchema: form })
})

test('says when the limit is reached', async () => {
  await gemini.keepKey(GOOD_KEY)
  await assert.rejects(writers.writerWith('gemini:gemini-busy').then((ask) => ask({})), /limit is reached/)
})

test('refuses an AI that is not on the list of places, or a model that is a path', async () => {
  await assert.rejects(writers.writerWith('other:model'), /no such AI/)
  await gemini.keepKey(GOOD_KEY)
  await assert.rejects(writers.writerWith('gemini:../files').then((ask) => ask({})), /no such AI/)
})

test('takes the first AI when none was chosen, and says how to get one when there is none', async () => {
  await assert.rejects(writers.writerWith(undefined), /Start Ollama/)
  await gemini.keepKey(GOOD_KEY)
  const ask = await writers.writerWith(undefined)
  assert.equal(await ask({}), '{"name":"Tea"}')
})
