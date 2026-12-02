import { describe, expect, it } from 'vitest'
import { dragResizedFrame, mediaKindOf, mediaKindOfFile, mediaKindOfMime, mediaMimeOf, playableKindOf } from './mediaFiles'

describe('PDF als Medium', () => {
  it('erkennt PDFs nach Endung, MIME-Typ und Dateiname', () => {
    expect(mediaKindOf('.images/Handbuch-1a2b.pdf')).toBe('document')
    expect(mediaKindOfFile('Handbuch.PDF')).toBe('document')
    expect(mediaMimeOf('x.pdf')).toBe('application/pdf')
    expect(mediaKindOfMime('application/pdf')).toBe('document')
  })

  it('PDFs sind abspielbar (eigener Rahmen), Bilder nicht', () => {
    expect(playableKindOf('.images/a.pdf')).toBe('document')
    expect(playableKindOf('.images/a.png')).toBeNull()
  })
})

describe('Größenänderung am Ziehpunkt', () => {
  it('PDFs ändern Breite und Höhe unabhängig voneinander', () => {
    expect(dragResizedFrame(true, { width: 400, height: 500 }, { dx: 50, dy: -100 })).toEqual({ width: 450, height: 400 })
  })

  it('Bilder und Videos behalten ihr Seitenverhältnis', () => {
    expect(dragResizedFrame(false, { width: 400, height: 225 }, { dx: 100, dy: 0 })).toEqual({ width: 500, height: 281.25 })
  })

  it('Mindestmaß 32 px', () => {
    expect(dragResizedFrame(true, { width: 100, height: 100 }, { dx: -500, dy: -500 })).toEqual({ width: 32, height: 32 })
  })
})
