import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_AUDIO,
  clamp01,
  endingCues,
  loadAudioPrefs,
  parseAudioPrefs,
  persistAudioPrefs,
  voiceFileName,
} from '../../src/game/audio.ts'
import {
  CHAPTERS,
  ENDINGS,
  STORY_BEATS,
  chapterRecord,
} from '../../src/game/narrative.ts'

function memoryStorage(initial: string | null = null) {
  let value = initial
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next
    },
    read: () => value,
  }
}

describe('audio preferences', () => {
  test('defaults when nothing is stored', () => {
    expect(parseAudioPrefs(null)).toEqual(DEFAULT_AUDIO)
  })

  test('defaults when the payload is not usable', () => {
    expect(parseAudioPrefs('not json')).toEqual(DEFAULT_AUDIO)
    expect(parseAudioPrefs('[]')).toEqual(DEFAULT_AUDIO)
    expect(parseAudioPrefs('{"version":2,"music":0.1}')).toEqual(DEFAULT_AUDIO)
  })

  test('clamps stored volumes and reads the mute flag', () => {
    const prefs = parseAudioPrefs('{"version":1,"muted":true,"music":4,"voice":-2}')
    expect(prefs.muted).toBe(true)
    expect(prefs.music).toBe(1)
    expect(prefs.voice).toBe(0)
  })

  test('clamp01 falls back for non-numbers', () => {
    expect(clamp01(Number.NaN, 0.4)).toBe(0.4)
    expect(clamp01(2)).toBe(1)
    expect(clamp01(-1)).toBe(0)
  })

  test('round-trips through storage', () => {
    const storage = memoryStorage()
    persistAudioPrefs({ version: 1, muted: true, music: 0.25, voice: 0.6 }, storage)
    expect(storage.read()).toBe(JSON.stringify({ version: 1, muted: true, music: 0.25, voice: 0.6 }))
    expect(loadAudioPrefs(storage)).toEqual({ version: 1, muted: true, music: 0.25, voice: 0.6 })
  })
})

describe('voice clip names', () => {
  test('a cue key becomes a portable mp3 filename', () => {
    expect(voiceFileName('lss-relay:open')).toBe('lss-relay-open.mp3')
    expect(voiceFileName('record-nav')).toBe('record-nav.mp3')
    expect(voiceFileName('  Wake:Complete ')).toBe('wake-complete.mp3')
    expect(voiceFileName('signal-colony:final')).toBe('signal-colony-final.mp3')
  })

  test('an ending owns a body cue and a final cue', () => {
    expect(endingCues('turn-home')).toEqual(['turn-home:body', 'turn-home:final'])
  })

  test('every story cue maps to a unique file', () => {
    const keys = [
      ...STORY_BEATS.map((beat) => beat.id),
      ...CHAPTERS.flatMap((chapter) => chapterRecord(chapter.id)?.id ?? []),
      ...ENDINGS.flatMap((ending) => endingCues(ending.id)),
    ]
    const files = keys.map(voiceFileName)
    expect(files.length).toBeGreaterThan(100)
    expect(new Set(files).size).toBe(keys.length)
  })
})
