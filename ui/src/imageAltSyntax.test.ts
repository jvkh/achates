import { describe, expect, it } from 'vitest'
import { IMAGE_ALT_SOURCE } from './markdownMarkers'

// Ein Medium mit eckigen Klammern im Titel muss als Medium erkannt werden, sonst bleibt es ein Link.
const imageLine = new RegExp(String.raw`^[ \t]*(?:>[ \t]*)*!\[(${IMAGE_ALT_SOURCE})\]\(([^)]+)\)[ \t]*$`)

describe('Alt-Text von Bildern und Medien', () => {
  it('erlaubt eckige Klammern im Alt-Text', () => {
    const match = imageLine.exec('![Tunnel of Love [50 fps].mp3](../.images/tunnel.mp3)')
    expect(match?.[1]).toBe('Tunnel of Love [50 fps].mp3')
    expect(match?.[2]).toBe('../.images/tunnel.mp3')
  })

  it('bleibt bei einfachen Alt-Texten unverändert', () => {
    expect(imageLine.exec('![Lied](.images/lied.mp3)')?.[1]).toBe('Lied')
  })

  it('erkennt keine Zeile mit offener Klammer im Alt-Text', () => {
    expect(imageLine.exec('![kaputt [x](.images/a.mp3)')).toBeNull()
  })
})
