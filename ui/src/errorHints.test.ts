import {describe,expect,it} from 'vitest'
import {errorHints} from './errorHints'

describe('errorHints', () => {
  it('gibt passende Hilfen für bekannte Fehler', () => {
    expect(errorHints('Lege zuerst ein Archiv an.')[0]).toContain('Archiv')
    expect(errorHints('The presentation window could not be opened. Please allow pop-ups for this site.')[0]).toContain('Pop-ups')
    expect(errorHints('Create an archive first.')[0]).toContain('Archiv')
  })

  it('fällt bei unbekannten Meldungen auf allgemeine Hilfen zurück', () => {
    const hints = errorHints('Irgendetwas ist passiert')
    expect(hints.length).toBeGreaterThan(0)
    expect(hints).toContain('Versuche die Aktion erneut.')
  })

  it('liefert höchstens drei Hilfen', () => {
    expect(errorHints('Speichern fehlgeschlagen Bild Server Export').length).toBeLessThanOrEqual(3)
  })
})
