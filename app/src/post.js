import { request } from 'node:http'

/** Sends JSON and waits as long as `most` milliseconds for all of the answer. `fetch` always gives up after 5 minutes. */
export function post(url, value, most) {
  return new Promise((resolve, reject) => {
    const asked = request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(most) }, (response) => {
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => resolve({ ok: response.statusCode === 200, status: response.statusCode, body: Buffer.concat(chunks) }))
    })
    asked.on('error', reject)
    asked.end(JSON.stringify(value))
  })
}
