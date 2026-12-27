/** Mixes the voice, and drums or music that step back while it speaks. */

import { writeFile } from 'node:fs/promises'
import { ffmpeg } from './run.js'
import { VOICE_STARTS } from './timeline.js'

export const RATE = 44100
const VOICE_LOUDNESS = 0.17
const MUSIC_LOUDNESS = 0.07
const HEARD = 0.02
const STEP_BACK = 0.62
const FADE_SECONDS = 0.5
const STEP_SECONDS = 0.15
const STEPS = 16

const CLEAR_VOICE = 'highpass=f=70,equalizer=f=3500:t=q:w=1:g=2,acompressor=threshold=-20dB:ratio=3:attack=8:release=120'

/** A file as numbers from -1 to 1, one channel. */
async function read(path, ...filter) {
  const bytes = await ffmpeg('-i', path, ...filter, '-f', 'f32le', '-ac', '1', '-ar', String(RATE), '-')
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
}

export async function secondsOf(path) {
  return (await read(path)).length / RATE
}

function add(track, sound, at, gain) {
  const from = Math.round(at * RATE)
  const end = Math.min(sound.length, track.length - from)
  for (let index = 0; index < end; index++) track[from + index] += sound[index] * gain
}

/** How loud the parts are that can be heard. */
export function loudness(sound) {
  let sum = 0
  let count = 0
  for (const value of sound) {
    if (Math.abs(value) <= HEARD) continue
    sum += value * value
    count++
  }
  return count === 0 ? 0 : Math.sqrt(sum / count)
}

function drum({ high, low, seconds, fade, skin }) {
  const sound = new Float32Array(Math.round(seconds * RATE))
  let turn = 0
  let seed = 1
  for (let index = 0; index < sound.length; index++) {
    const time = index / RATE
    seed = (seed * 16807) % 2147483647
    turn += (2 * Math.PI * (low + (high - low) * Math.exp(-time * 28))) / RATE
    sound[index] = Math.sin(turn) * Math.exp(-time * fade) + skin * ((seed / 2147483647) * 2 - 1) * Math.exp(-time * 160)
  }
  return sound
}

/** A calm hand drum rhythm, made here so there's nothing to license. */
export function drums(seconds) {
  const track = new Float32Array(Math.round(seconds * RATE))
  const deep = drum({ high: 150, low: 78, seconds: 0.6, fade: 7, skin: 0.15 })
  const bright = drum({ high: 420, low: 392, seconds: 0.35, fade: 16, skin: 0.25 })
  const soft = drum({ high: 330, low: 300, seconds: 0.2, fade: 34, skin: 0.3 })
  const rhythm = { 0: [deep, 0.3], 3: [soft, 0.09], 4: [bright, 0.13], 6: [soft, 0.08], 8: [deep, 0.2], 10: [bright, 0.11], 11: [soft, 0.07], 12: [bright, 0.13], 14: [soft, 0.09], 15: [soft, 0.07] }
  for (let step = 0; step * STEP_SECONDS < seconds; step++) {
    const beat = rhythm[step % STEPS]
    if (beat) add(track, beat[0], step * STEP_SECONDS, beat[1])
  }
  return track
}

async function music(path, seconds) {
  const sound = await read(path, '-t', String(seconds))
  const track = new Float32Array(Math.round(seconds * RATE))
  const loud = loudness(sound)
  if (loud === 0) return track
  for (let at = 0; at < track.length; at += sound.length) add(track, sound, at / RATE, MUSIC_LOUDNESS / loud)
  return track
}

/** Turns `track` down wherever `voice` can be heard, quickly down and slowly up again. */
export function stepBack(track, voice) {
  let speaking = 0
  return track.map((value, index) => {
    const now = Math.abs(voice[index]) > HEARD ? 1 : 0
    speaking += (now - speaking) / (RATE * (now > speaking ? 0.01 : 0.25))
    return value * (1 - STEP_BACK * Math.min(1, speaking * 1.6))
  })
}

export function wav(sound) {
  const bytes = Buffer.alloc(44 + sound.length * 2)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(36 + sound.length * 2, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(RATE, 24)
  bytes.writeUInt32LE(RATE * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(sound.length * 2, 40)
  sound.forEach((value, index) => bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + index * 2))
  return bytes
}

/** Writes the ad's whole sound to `out`. `lines` holds a path or null for each scene. False when the ad is silent. */
export async function mix({ ad, lines, times, seconds, musicPath, out }) {
  const hasMusic = ad.music === 'drums' || (ad.music === 'own' && musicPath)
  if (!hasMusic && lines.every((line) => line === null)) return false
  const voice = new Float32Array(Math.round(seconds * RATE))
  for (const [index, line] of lines.entries()) {
    if (line === null) continue
    const sound = await read(line, '-af', CLEAR_VOICE)
    add(voice, sound, times[index].start + VOICE_STARTS, VOICE_LOUDNESS / (loudness(sound) || 1))
  }
  const behind = hasMusic ? stepBack(ad.music === 'drums' ? drums(seconds) : await music(musicPath, seconds), voice) : voice.map(() => 0)
  const fade = RATE * FADE_SECONDS
  await writeFile(out, wav(voice.map((value, index) => Math.tanh((value + behind[index]) * 1.3) * Math.min(1, (voice.length - index) / fade))))
  return true
}
