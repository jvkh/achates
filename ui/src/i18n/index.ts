import { useSyncExternalStore } from 'react'
import english from './en'

// German is the source language: the text in code is the German original and
// doubles as the lookup key. English strings live in ./en/*.ts.
export type Language = 'de' | 'en'

export const languages: Array<{ code: Language; name: string }> = [
  { code: 'de', name: 'Deutsch' },
  { code: 'en', name: 'English' },
]

const dictionary = new Map(Object.entries(english))

const isLanguage = (value: unknown): value is Language => value === 'de' || value === 'en'

export function detectSystemLanguage(): Language {
  const candidates = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const candidate of candidates) {
    const base = candidate?.toLowerCase().split('-')[0]
    if (isLanguage(base)) return base
  }
  return 'en'
}

let current: Language = detectSystemLanguage()
document.documentElement.lang = current
const listeners = new Set<() => void>()

export function getLanguage(): Language {
  return current
}

export function setLanguage(value: unknown) {
  if (!isLanguage(value) || value === current) return
  current = value
  document.documentElement.lang = value
  listeners.forEach(listener => listener())
}

// Applies the saved language of a user, or the browser language if none is saved.
export function restoreLanguage(saved: unknown) {
  setLanguage(isLanguage(saved) ? saved : detectSystemLanguage())
}

// Translates a German source string. Placeholders use the form {name}.
export function t(text: string, params?: Record<string, string | number>): string {
  let result = current === 'en' ? dictionary.get(text) ?? text : text
  if (params) result = result.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match))
  return result
}

// BCP 47 tag for Intl and toLocale* calls.
export function localeTag(): string {
  return current === 'en' ? 'en-US' : 'de-DE'
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Re-renders the calling component when the language changes.
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getLanguage)
}
