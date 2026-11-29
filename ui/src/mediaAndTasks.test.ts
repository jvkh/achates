import { beforeAll, describe, expect, it } from 'vitest'
import { normalizeTaskState, taskIsChecked, taskIsFixed, taskNextState, TASK_PREFIX_RE } from './markdownMarkers'
import { extensionOf, mediaKindOf, mediaKindOfFile, mediaMimeOf, mediaMimeOfFile, mediaKindOfMime, mediaNameMatches, playableKindOf } from './mediaFiles'

// i18n liest beim Import document und navigator; ohne DOM-Umgebung reicht ein Stub, wie in notePreviewHtml.test.ts.
let mediaPlayer: typeof import('./mediaPlayer')
let tagCombobox: typeof import('./tagCombobox')
beforeAll(async () => {
  const g = globalThis as Record<string, unknown>
  g.document ??= { documentElement: { lang: '' } }
  g.navigator ??= { language: 'de-DE', languages: ['de-DE'] }
  g.localStorage ??= { getItem: () => null, setItem: () => {} }
  mediaPlayer = await import('./mediaPlayer')
  tagCombobox = await import('./tagCombobox')
})
const mediaBoxSize = (...args: Parameters<typeof mediaPlayer.mediaBoxSize>) => mediaPlayer.mediaBoxSize(...args)
const sameMediaBoxes = (...args: Parameters<typeof mediaPlayer.sameMediaBoxes>) => mediaPlayer.sameMediaBoxes(...args)
const chooseTag = (...args: Parameters<typeof tagCombobox.chooseTag>) => tagCombobox.chooseTag(...args)
const splitTagInput = (...args: Parameters<typeof tagCombobox.splitTagInput>) => tagCombobox.splitTagInput(...args)
const tagSuggestions = (...args: Parameters<typeof tagCombobox.tagSuggestions>) => tagCombobox.tagSuggestions(...args)
const MEDIA_VIDEO_CONTROLS_HEIGHT = 44
const MEDIA_AUDIO_HEIGHT = 56

describe('Aufgabenkästchen', () => {
  it('erkennt offen, erledigt und die festen Zustände', () => {
    expect(TASK_PREFIX_RE.exec('[ ] Text')?.[1]).toBe(' ')
    expect(TASK_PREFIX_RE.exec('[X]')?.[1]).toBe('X')
    expect(TASK_PREFIX_RE.exec('[+] Text')?.[1]).toBe('+')
    expect(TASK_PREFIX_RE.exec('[-] Text')?.[1]).toBe('-')
    expect(TASK_PREFIX_RE.exec('[?] Text')).toBeNull()
  })

  it('normalisiert X und bewertet Zustände', () => {
    expect(normalizeTaskState('X')).toBe('x')
    expect(taskIsChecked('x')).toBe(true)
    expect(taskIsChecked('+')).toBe(true)
    expect(taskIsChecked('-')).toBe(false)
    expect(taskIsFixed('+')).toBe(true)
    expect(taskIsFixed('-')).toBe(true)
    expect(taskIsFixed('x')).toBe(false)
  })

  it('wechselt im Editor: offen und erledigt, feste Zustände bleiben fest', () => {
    expect(taskNextState(' ')).toBe('x')
    expect(taskNextState('x')).toBe(' ')
    expect(taskNextState('+')).toBe('-')
    expect(taskNextState('-')).toBe('+')
  })
})

describe('Tag-Vorschläge', () => {
  const options = ['Projekt', 'Recherche', 'privat', 'info']

  it('schlägt das Tag hinter dem letzten Komma vor und lässt eingetragene aus', () => {
    expect(tagSuggestions(options, 'Projekt, re')).toEqual(['Recherche'])
    expect(tagSuggestions(options, 'Projekt, ')).toEqual(['Recherche', 'privat', 'info'])
  })

  it('filtert ohne Groß- und Kleinschreibung und setzt Treffer am Anfang nach vorn', () => {
    expect(tagSuggestions(options, 'PR')).toEqual(['Projekt', 'privat'])
    expect(tagSuggestions(['xprojekt', 'Projekt'], 'pro')).toEqual(['Projekt', 'xprojekt'])
  })

  it('übernimmt das gewählte Tag mit Komma für das nächste', () => {
    expect(chooseTag('', 'Projekt')).toBe('Projekt, ')
    expect(chooseTag('Projekt, re', 'Recherche')).toBe('Projekt, Recherche, ')
    expect(splitTagInput('a, b')).toEqual({ head: 'a,', fragment: 'b' })
  })
})

describe('Multimedia-Dateien', () => {
  it('bestimmt die Art nach der Endung, ohne Groß- und Kleinschreibung und Abfrageteile', () => {
    expect(mediaKindOf('.images/Film.MP4')).toBe('video')
    expect(mediaKindOf('.images/lied.m4a?x=1')).toBe('audio')
    expect(mediaKindOf('.images/bild.webp')).toBe('image')
    expect(mediaKindOf('.images/skript.exe')).toBeNull()
    expect(playableKindOf('.images/bild.png')).toBeNull()
    expect(playableKindOf('.images/lied.flac')).toBe('audio')
    expect(extensionOf('a/b.c.wav#t=3')).toBe('wav')
  })

  it('erkennt Dateinamen mit "#" oder "?" am Namen, nicht als Abfrageteil', () => {
    expect(mediaKindOfFile('Urlaub #1.mp4')).toBe('video')
    expect(mediaKindOfFile('Was ist das?.MOV')).toBe('video')
    expect(mediaKindOfFile('Skript.exe')).toBeNull()
  })

  it('filtert nach Name ohne Groß- und Kleinschreibung; leere Suche trifft alles', () => {
    expect(mediaNameMatches('Sommer-Foto.JPG', 'sommer')).toBe(true)
    expect(mediaNameMatches('Sommer-Foto.JPG', '  foto ')).toBe(true)
    expect(mediaNameMatches('Sommer-Foto.JPG', 'winter')).toBe(false)
    expect(mediaNameMatches('Sommer-Foto.JPG', '')).toBe(true)
  })

  it('liefert MIME-Typ nach Endung und Art nach MIME', () => {
    expect(mediaMimeOf('x.m4a')).toBe('audio/mp4')
    expect(mediaMimeOfFile('Urlaub #1.M4A')).toBe('audio/mp4')
    expect(mediaKindOfMime('video/webm')).toBe('video')
    expect(mediaKindOfMime('audio/mpeg')).toBe('audio')
    expect(mediaKindOfMime('image/png')).toBe('image')
  })

  it('reserviert Video mit Steuerleiste und Audio in fester Höhe', () => {
    expect(mediaBoxSize('audio', null, 1000)).toEqual({ width: 420, height: MEDIA_AUDIO_HEIGHT })
    const video = mediaBoxSize('video', null, 1000)
    expect(video).toEqual({ width: 560, height: Math.round(560 * 9 / 16) + MEDIA_VIDEO_CONTROLS_HEIGHT })
    // Breite ist durch den verfügbaren Platz begrenzt; die Höhe folgt dem Seitenverhältnis.
    expect(mediaBoxSize('video', null, 300).width).toBe(300)
    expect(mediaBoxSize('video', { width: 480, height: 200 }, 1000)).toEqual({ width: 480, height: 200 + MEDIA_VIDEO_CONTROLS_HEIGHT })
    // Ohne Höhenmaß folgt das Video seinem Seitenverhältnis; ein Höhenmaß gilt auch über der Obergrenze.
    expect(mediaBoxSize('video', { width: 400 }, 1000, 3 / 4)).toEqual({ width: 400, height: 300 + MEDIA_VIDEO_CONTROLS_HEIGHT })
    expect(mediaBoxSize('video', { width: 800 }, 1000).height).toBe(360 + MEDIA_VIDEO_CONTROLS_HEIGHT)
    expect(mediaBoxSize('video', { width: 800, height: 500 }, 1000).height).toBe(500 + MEDIA_VIDEO_CONTROLS_HEIGHT)
  })

  it('vergleicht Player-Boxen für die Aktualisierung', () => {
    const box = { key: '1', kind: 'video' as const, src: 'a', left: 0, top: 0, width: 1, height: 1 }
    expect(sameMediaBoxes([box], [{ ...box }])).toBe(true)
    expect(sameMediaBoxes([box], [{ ...box, top: 2 }])).toBe(false)
  })
})
