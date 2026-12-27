import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { post } from '../src/post.js'

const server = createServer((request, response) => {
  if (request.url === '/never') return
  response.writeHead(request.url === '/no' ? 500 : 200)
  request.pipe(response)
})
let address
before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  address = `http://127.0.0.1:${server.address().port}`
})
after(() => {
  server.closeAllConnections()
  server.close()
})

test('answers with everything that came back', async () => {
  const { ok, body } = await post(`${address}/yes`, { text: 'hi' }, 1000)
  assert.deepEqual([ok, JSON.parse(body)], [true, { text: 'hi' }])
})

test('says when the other side refused', async () => assert.equal((await post(`${address}/no`, 1, 1000)).ok, false))

test('gives up after the time it was given', () => assert.rejects(post(`${address}/never`, 1, 50)))
