import {describe,it,expect} from 'vitest'
import {replaceCalloutHeadType} from './markdownMarkers'

describe('replaceCalloutHeadType', () => {
  it('replaces the bare type', () => {
    expect(replaceCalloutHeadType('[!tip] Titel','bug')).toBe('[!bug] Titel')
  })
  it('keeps symbol, shadow and state', () => {
    expect(replaceCalloutHeadType('[!tip:★:shadow]+ x','warning')).toBe('[!warning:★:shadow]+ x')
    expect(replaceCalloutHeadType('[!tip::shadow]-','note')).toBe('[!note::shadow]-')
  })
  it('keeps leading whitespace', () => {
    expect(replaceCalloutHeadType('  [!info:ⓘ]','tip')).toBe('  [!tip:ⓘ]')
  })
  it('returns null without a header', () => {
    expect(replaceCalloutHeadType('Text [!tip]','bug')).toBeNull()
  })
})
