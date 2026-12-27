import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const start = promisify(execFile)
const MOST_OUTPUT = 512 * 1024 * 1024

/** Runs a program without a shell, so no text of the ad can become a command. Answers with what it printed, as bytes. */
export async function run(program, args) {
  try {
    const { stdout } = await start(program, args, { encoding: 'buffer', maxBuffer: MOST_OUTPUT })
    return stdout
  } catch (error) {
    const said = error.stderr?.toString().trim().split('\n').slice(-3).join(' ')
    throw new Error(`${program} failed: ${said || error.message}`, { cause: error })
  }
}

export const ffmpeg = (...args) => run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args])

/** The kinds of stream in a file, such as `video` and `audio`. Fails for anything that isn't media. */
export async function streamsOf(path) {
  const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', path])
  return out.toString().split('\n').map((line) => line.replace(/,.*$/, '').trim()).filter(Boolean)
}
