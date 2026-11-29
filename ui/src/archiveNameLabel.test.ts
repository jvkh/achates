import { describe, expect, it } from 'vitest'
import { fitArchiveName } from './archiveNameLabel'

// Simple width model: every character is 0.5em wide.
const measure = (text: string, fontSize: number) => text.length * fontSize * 0.5

describe('fitArchiveName', () => {
  it('keeps 15px when the name fits', () => {
    expect(fitArchiveName('Notizen', 200, measure)).toEqual({ text: 'Notizen', fontSize: 15 })
  })

  it('shrinks the font down to 13px before truncating', () => {
    // 20 chars: 15px -> 150px, 13px -> 130px; available 140 -> must shrink, not truncate
    const fit = fitArchiveName('a'.repeat(20), 140, measure)
    expect(fit.text).toBe('a'.repeat(20))
    expect(fit.fontSize).toBeLessThan(15)
    expect(fit.fontSize).toBeGreaterThanOrEqual(13)
  })

  it('appends "..." at 13px when even the minimum size does not fit', () => {
    const fit = fitArchiveName('Familienarchiv', 80, measure)
    expect(fit.fontSize).toBe(13)
    expect(fit.text.endsWith('...')).toBe(true)
    expect(measure(fit.text, 13)).toBeLessThanOrEqual(80)
    expect(fit.text.length).toBeLessThan('Familienarchiv'.length + 3)
  })
})
