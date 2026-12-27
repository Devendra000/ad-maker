/** Makes the video of an ad: lines, clips, pictures, sound, and all of it together. One ad at a time. */

import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AdError, FPS, isPicture, SIZES } from './ad.js'
import { photograph } from './browser.js'
import { ffmpeg } from './run.js'
import { mix, secondsOf } from './sound.js'
import { fileOf, folderOf, load } from './store.js'
import { lengthOf, timeline } from './timeline.js'
import { speak } from './voice.js'

/** Clips wait here for the browsers, which fetch them from this server. */
export const CLIPS = await mkdtemp(join(tmpdir(), 'ad-clips-'))
const CLIP_WIDTH = 1080

const states = new Map()
let queue = Promise.resolve()

export const stateOf = (id) => states.get(id) ?? { phase: 'idle' }
export const isBusy = (id) => !['idle', 'done', 'failed'].includes(stateOf(id).phase)

export function start(id) {
  if (isBusy(id)) return
  states.set(id, { phase: 'waiting' })
  queue = queue.then(async () => {
    try {
      await make(id, (phase, progress = null) => states.set(id, { phase, progress }))
      states.set(id, { phase: 'done' })
    } catch (error) {
      console.error(`The video of ${id} failed`, error)
      states.set(id, { phase: 'failed', problem: error.message })
    }
  })
}

/** What the stage shows: the ad's scenes with their times, and where their pictures come from. */
export function showOf(ad, times, clips) {
  return {
    size: SIZES[ad.size],
    colors: ad.colors,
    scenes: ad.scenes.map((scene, index) => ({ ...times[index], kind: scene.kind, heading: scene.heading, detail: scene.detail, points: scene.points, frame: scene.frame, clip: clips[index] })),
  }
}

async function make(id, tell) {
  const ad = await load(id)
  if (ad.scenes.length === 0) throw new AdError('Add a scene first')
  const work = await mkdtemp(join(CLIPS, 'video-'))
  try {
    const lines = []
    for (const [index, scene] of ad.scenes.entries()) {
      tell('voice', index / ad.scenes.length)
      lines.push(ad.speaks && scene.voice ? await speak(join(folderOf(id), 'voice'), { text: scene.voice, emotion: ad.emotion, take: scene.take }) : null)
    }
    const times = timeline(ad.scenes, await Promise.all(lines.map((path) => (path ? secondsOf(path) : 0))))
    const seconds = lengthOf(times)

    tell('clips')
    const clips = []
    for (const [index, scene] of ad.scenes.entries()) clips.push(await clipOf(id, scene, times[index].seconds, work, index))

    tell('pictures', 0)
    const pictures = join(work, 'pictures')
    await mkdir(pictures)
    const url = `http://127.0.0.1:${process.env.PORT ?? 3050}/stage/stage.html`
    await photograph({ url, show: showOf(ad, times, clips), size: SIZES[ad.size], count: Math.round(seconds * FPS), folder: pictures, onProgress: (progress) => tell('pictures', progress) })

    tell('sound')
    const sound = join(work, 'sound.wav')
    const isHeard = await mix({ ad, lines, times, seconds, musicPath: ad.musicFile && fileOf(id, ad.musicFile), out: sound })
    const video = join(work, 'video.mp4')
    await ffmpeg(
      ...['-framerate', String(FPS), '-i', join(pictures, '%05d.jpg')],
      ...(isHeard ? ['-i', sound, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '44100', '-c:a', 'aac', '-b:a', '192k'] : []),
      ...['-vf', 'scale=in_range=full:out_range=tv', '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-t', seconds.toFixed(3), video],
    )
    const kept = fileOf(id, 'video.mp4')
    // The work folder can be on another disk, where a file can't simply be renamed over.
    await ffmpeg('-i', video, '-c', 'copy', '-movflags', '+faststart', `${kept}.part.mp4`)
    await rename(`${kept}.part.mp4`, kept)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

/** A picture as it is, or a video cut into single pictures, so every moment is shown exactly. */
async function clipOf(id, scene, seconds, work, index) {
  if (scene.kind !== 'media' || !scene.media) return null
  if (isPicture(scene.media)) return { picture: `/files/${id}/${scene.media}` }
  const folder = join(work, `clip-${index}`)
  await mkdir(folder)
  await ffmpeg('-ss', String(scene.from), '-t', String(seconds), '-i', fileOf(id, scene.media), '-vf', `fps=${FPS},scale='min(${CLIP_WIDTH},iw)':-2`, '-q:v', '2', join(folder, '%05d.jpg'))
  const count = (await readdir(folder)).length
  if (count === 0) throw new AdError(`The video of scene ${index + 1} is shorter than where it should start`)
  return { frames: `/clips/${folder.slice(CLIPS.length + 1)}`, count }
}
