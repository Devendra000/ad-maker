import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AdError } from '../src/ad.js'
import { pickColors, pickPages, problemWith, publicHost, readAddress } from '../src/visit.js'
import { describe, placeRecordings } from '../src/writer.js'

test('understands addresses the way people type them', () => {
  assert.equal(readAddress(' localhost:3000 ').href, 'http://localhost:3000/')
  assert.equal(readAddress('example.com/cars').href, 'https://example.com/cars')
  assert.equal(readAddress('http://127.0.0.1:8080').href, 'http://127.0.0.1:8080/')
})

test('refuses anything that is not a website', () => {
  for (const typed of ['', 'file:///etc/passwd', 'chrome://settings', 'http://', undefined]) assert.throws(() => readAddress(typed), AdError)
})

test('shows one page from each part of the same website', () => {
  const links = ['/', '/login', 'https://other.example/x', '/cars', '/cars/one', '/bikes'].map((href) => ({ href: new URL(href, 'http://localhost:3000').href }))
  assert.deepEqual(pickPages(links, new URL('http://localhost:3000/')), ['http://localhost:3000/cars', 'http://localhost:3000/bikes'])
})

test('takes the color a website uses most, and no greys', () => {
  assert.deepEqual(pickColors(['rgb(240, 240, 240)', 'rgb(200, 0, 0)', 'rgb(200, 0, 0)', 'rgb(0, 0, 200)', 'rgba(0, 0, 0, 0)', '']), ['#c80000', '#5a0000', '#17181c'])
  assert.equal(pickColors(['rgb(0, 0, 0)', '']), null)
})

test('never shows an address that only works on this computer', () => {
  assert.equal(publicHost('http://localhost:3000/', 'http://192.168.1.4/'), '')
  assert.equal(publicHost('https://www.example.com/cars', 'http://localhost:3000'), 'example.com')
})

test('uses every recording once, also when the AI mixes them up', () => {
  const scene = (kind) => ({ kind, frame: 'plain', media: null })
  const ad = { scenes: ['words', 'media', 'media', 'media', 'end'].map(scene) }
  const placed = placeRecordings(ad, [0, 2, 2, 7, 1], ['one.mp4', 'two.mp4'])
  assert.deepEqual(placed.scenes.map(({ kind, media }) => [kind, media]), [['words', null], ['media', 'two.mp4'], ['media', 'one.mp4'], ['words', null], ['end', null]])
})

test('gives every page its share of what the AI reads', () => {
  const page = { title: 'T', description: '', headings: [], text: 'x'.repeat(20000) }
  const told = describe('Shop', [page, page, page])
  assert.ok(told.length < 9200)
  assert.ok(told.includes('Page 3: T'))
})

test('never makes an ad out of an error page', () => {
  assert.match(problemWith('http://localhost:3000/', 500), /shows an error \(500\)/)
  assert.equal(problemWith('http://localhost:3000/', 200), null)
})
