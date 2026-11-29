import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { endingCues, voiceFileName } from '../../src/game/audio.ts'
import { ENDINGS, LOG_FRAGMENTS, STORY_BEATS } from '../../src/game/narrative.ts'

const VOICE_DIR = join(import.meta.dir, '../../public/audio/voice')

describe('story audio assets', () => {
  test('every story cue has a clip in the voice folder', () => {
    const cues = [
      ...STORY_BEATS.map((beat) => beat.id),
      ...LOG_FRAGMENTS.map((record) => record.id),
      ...ENDINGS.flatMap((ending) => endingCues(ending.id)),
    ]
    const missing = cues.filter((cue) => !existsSync(join(VOICE_DIR, voiceFileName(cue))))
    expect(missing).toEqual([])
  })
})
