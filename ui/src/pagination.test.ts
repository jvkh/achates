import { describe, expect, it } from 'vitest'
import { clampPage, pageBounds, pageCount } from './pagination'

describe('pageCount', () => {
  it('rundet auf volle Seiten auf', () => {
    expect(pageCount(0, 24)).toBe(1)
    expect(pageCount(24, 24)).toBe(1)
    expect(pageCount(25, 24)).toBe(2)
    expect(pageCount(10000, 24)).toBe(417)
  })
})

describe('clampPage', () => {
  it('lässt gültige Seiten unverändert und begrenzt andere', () => {
    expect(clampPage(2, 100, 24)).toBe(2)
    expect(clampPage(-1, 100, 24)).toBe(0)
    expect(clampPage(9, 100, 24)).toBe(4)
    expect(clampPage(3, 0, 24)).toBe(0)
  })
})

describe('pageBounds', () => {
  it('liefert den Ausschnitt einer Seite', () => {
    expect(pageBounds(100, 24, 0)).toEqual({ start: 0, end: 24 })
    expect(pageBounds(100, 24, 4)).toEqual({ start: 96, end: 100 })
  })

  it('begrenzt eine veraltete Seitennummer auf die letzte Seite', () => {
    expect(pageBounds(30, 24, 5)).toEqual({ start: 24, end: 30 })
  })

  it('ist für eine leere Liste leer', () => {
    expect(pageBounds(0, 24, 0)).toEqual({ start: 0, end: 0 })
  })
})
