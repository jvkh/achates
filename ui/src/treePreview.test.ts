import {describe,expect,it} from 'vitest'
import {notePreviewLines, notePreviewText} from './treePreview'

describe('notePreviewLines', () => {
  it('liefert die ersten inhaltlichen Zeilen als Text, ohne Codeblöcke und Leerzeilen', () => {
    expect(notePreviewLines('# Titel\n\nEins **fett**\n```\ncode\n```\n- Zwei\n> Drei\nVier',4)).toEqual(['Titel','Eins fett','Zwei','Drei'])
  })

  it('hält sich an die Zeilenzahl', () => {
    expect(notePreviewLines('a\nb\nc',2)).toEqual(['a','b'])
    expect(notePreviewLines('',5)).toEqual([])
  })
})

describe('notePreviewText', () => {
  it('nimmt die erste inhaltliche Zeile ohne Überschrift- und Listenzeichen', () => {
    expect(notePreviewText('# Titel\n\n- Erster Punkt\n')).toBe('Titel')
    expect(notePreviewText('\n\n> Zitat\n')).toBe('Zitat')
    expect(notePreviewText('- [x] Aufgabe')).toBe('Aufgabe')
  })

  it('entfernt Fett, Kursiv, Durchstreichung, Markierung und Code', () => {
    expect(notePreviewText('**Erster** *Satz* ~~alt~~ ==wichtig== `code`')).toBe('Erster Satz alt wichtig code')
  })

  it('entfernt Achates-Markierungen und Callout-Köpfe', () => {
    expect(notePreviewText('[!a:center]Zentriert[!a]')).toBe('Zentriert')
    expect(notePreviewText('> [!note] Hinweistext')).toBe('Hinweistext')
    expect(notePreviewText('[!C:red:yellow]Farbig[!C] Text')).toBe('Farbig Text')
  })

  it('ersetzt Links durch ihren Text und entfernt Adressen, Bilder und Fußnoten', () => {
    expect(notePreviewText('Siehe [Doku](https://example.com) und [[Ziel]]')).toBe('Siehe Doku und Ziel')
    expect(notePreviewText('Text https://example.com Ende')).toBe('Text Ende')
    expect(notePreviewText('![Bild](a.png)\nDanach')).toBe('Danach')
    expect(notePreviewText('Aussage[^1]')).toBe('Aussage')
  })

  it('überspringt Codeblöcke, Trennlinien und Tabellen-Trennzeilen', () => {
    expect(notePreviewText('```py\nprint(1)\n```\n---\n| a | b |\n|---|---|\nText')).toBe('a b')
    expect(notePreviewText('\n\n')).toBe('')
  })

  it('kürzt auf 160 Zeichen', () => {
    expect(notePreviewText('x'.repeat(300))).toHaveLength(160)
  })
})
