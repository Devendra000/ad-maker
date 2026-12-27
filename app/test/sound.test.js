import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drums, loudness, RATE, stepBack, wav } from '../src/sound.js'

test('the music steps back while the voice speaks, and comes back after', () => {
  const music = new Float32Array(RATE * 3).fill(0.5)
  const voice = new Float32Array(RATE * 3).fill(0.4, 0, RATE)
  const mixed = stepBack(music, voice)
  assert.ok(mixed[RATE / 2] < 0.25)
  assert.ok(mixed[RATE * 3 - 1] > 0.49)
})

test('the drums fill the whole ad without getting too loud', () => {
  const track = drums(6)
  assert.equal(track.length, RATE * 6)
  assert.ok(loudness(track.slice(RATE * 4)) > 0)
  assert.ok(track.every((value) => Math.abs(value) < 1))
})

test('silence has no loudness', () => assert.equal(loudness(new Float32Array(100)), 0))

test('a sound file says how long it is and never overflows', () => {
  const file = wav(new Float32Array([0, 2, -2]))
  assert.equal(file.length, 50)
  assert.equal(file.readUInt32LE(40), 6)
  assert.deepEqual([file.readInt16LE(46), file.readInt16LE(48)], [32767, -32767])
})
