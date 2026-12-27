import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AdError, cleanAd } from '../src/ad.js'

const FILE = '12345678-1234-1234-1234-123456789abc.mp4'

test('fills in what is missing', () => {
  const ad = cleanAd({ scenes: [{}] })
  assert.equal(ad.name, 'New ad')
  assert.equal(ad.size, 'tall')
  assert.deepEqual([ad.scenes[0].kind, ad.scenes[0].seconds, ad.scenes[0].media], ['words', 3, null])
})

test('keeps line breaks and letters of any language, and drops control characters', () => {
  assert.equal(cleanAd({ scenes: [{ heading: ' तीन\nपत्ती\u0007! ' }] }).scenes[0].heading, 'तीन\nपत्ती !')
})

test('refuses text that is too long, and says which', () => {
  assert.throws(() => cleanAd({ scenes: [{}, { voice: 'a'.repeat(301) }] }), new AdError('The voice of scene 2 is longer than 300 letters'))
})

test('refuses files it did not name itself', () => {
  for (const media of ['../../etc/passwd', '/etc/passwd', 'clip.mp4', `../${FILE}`, `${FILE}/x`, 7]) assert.throws(() => cleanAd({ scenes: [{ media }] }), AdError)
  assert.equal(cleanAd({ scenes: [{ media: FILE }] }).scenes[0].media, FILE)
})

test('keeps numbers within what a scene can take', () => {
  const [scene] = cleanAd({ scenes: [{ seconds: 9999, from: -4, take: 1.6 }] }).scenes
  assert.deepEqual([scene.seconds, scene.from, scene.take], [20, 0, 2])
  assert.equal(cleanAd({ scenes: [{ seconds: NaN }] }).scenes[0].seconds, 3)
})

test('refuses anything that is not an ad', () => {
  for (const raw of [null, 'ad', [], {}, { scenes: Array(21).fill({}) }, { scenes: [null] }]) assert.throws(() => cleanAd(raw), AdError)
})

test('leaves out colors that are not colors', () => {
  assert.deepEqual(cleanAd({ scenes: [], colors: ['#112233', 'red;}', 4] }).colors, ['#112233'])
})
