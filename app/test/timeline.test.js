import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FPS } from '../src/ad.js'
import { lengthOf, timeline } from '../src/timeline.js'

test('a scene without a voice lasts as long as asked', () => {
  assert.deepEqual(timeline([{ seconds: 3 }, { seconds: 2 }], [0, 0]), [{ start: 0, seconds: 3 }, { start: 3, seconds: 2 }])
})

test('no scene ends before its line does', () => {
  const [first, last] = timeline([{ seconds: 2 }, { seconds: 2 }], [5, 5])
  assert.ok(first.seconds > 5.25)
  assert.ok(last.seconds > first.seconds, 'the last picture stays a little')
})

test('every scene is a whole number of pictures', () => {
  const times = timeline([{ seconds: 2.11 }, { seconds: 1.03 }], [0, 1.777])
  for (const { seconds } of times) assert.ok(Math.abs(seconds * FPS - Math.round(seconds * FPS)) < 1e-6)
  assert.ok(Math.abs(lengthOf(times) - times[1].start - times[1].seconds) < 1e-9)
})
