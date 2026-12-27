import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AdError } from '../src/ad.js'
import { readDraft } from '../src/writer.js'

test('turns the answer of the local AI into an ad', () => {
  const ad = readDraft(JSON.stringify({ name: 'Tea', scenes: [{ kind: 'media', heading: 'Look', voice: 'Look at that!', points: [{ heading: 'x' }], media: '12345678-1234-1234-1234-123456789abc.mp4' }] }))
  assert.equal(ad.name, 'Tea')
  assert.deepEqual([ad.scenes[0].frame, ad.scenes[0].media, ad.scenes[0].points], ['phone', null, []])
})

test('refuses an answer without scenes or that is not JSON', () => {
  assert.throws(() => readDraft('Sure! Here is your ad'), AdError)
  assert.throws(() => readDraft('{"name":"Tea","scenes":[]}'), AdError)
})
