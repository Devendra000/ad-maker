/** When everything happens. The voice sets the pace: no scene ends before its line does. */

import { FPS } from './ad.js'

export const VOICE_STARTS = 0.25
const PAUSE_AFTER_VOICE = 0.45
const LAST_SCENE_STAYS = 0.8

/** `voices` holds how long each scene's line takes in seconds, or 0 without one. Lengths fall on whole pictures. */
export function timeline(scenes, voices) {
  let start = 0
  return scenes.map((scene, index) => {
    const spoken = voices[index] > 0 ? VOICE_STARTS + voices[index] + PAUSE_AFTER_VOICE : 0
    const stay = index === scenes.length - 1 ? LAST_SCENE_STAYS : 0
    const seconds = Math.ceil(Math.max(scene.seconds, spoken + (spoken > 0 ? stay : 0)) * FPS - 1e-6) / FPS
    const placed = { start, seconds }
    start += seconds
    return placed
  })
}

export const lengthOf = (times) => times.reduce((sum, { seconds }) => sum + seconds, 0)
