import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { t } from './i18n'
import { currentPopupTrigger, focusAndOpen, toolbarRowOf } from './menuKeyboard'

// Ein Bereich der Tastatursteuerung. Erreichbar mit Strg+Ziffer; die Ziffer steht in der Bubble.
export type KeyArea = {
  // Buchstabe oder Ziffer; Buchstaben wirken nur, wenn ein Bereich mit diesem Buchstaben erreichbar ist.
  key: string
  // Kurzer Zusatz in der Bubble, etwa der Name des Menüs (bereits übersetzt).
  hint?: string
  // Elemente des Bereichs; Tab bleibt darin, Escape aus einem dieser Elemente führt zurück in den Editor.
  members?: string
  // Element, auf das sich die Bubble bezieht.
  frame: () => HTMLElement | null
  // Lage der Bubble relativ zum Element: x/y ist der Anker, align bestimmt, ob die Bubble rechts oder links davon liegt (center: x ist ihre Mitte), y ist ihre Mitte.
  anchor: (rect: DOMRect, element: HTMLElement) => BubblePosition
  // Setzt den Fokus in den Bereich bzw. betätigt bei Einzel-Schaltern direkt den Schalter; false, wenn nichts davon möglich ist.
  focus: () => boolean
}

export type BubblePosition = { x: number; y: number; align: 'start' | 'end' | 'center' }

const BUBBLE_TRANSFORM: Record<BubblePosition['align'], string> = {
  start: 'translate(0, -50%)',
  end: 'translate(-100%, -50%)',
  center: 'translate(-50%, -50%)',
}
export type AreaBubble = BubblePosition & { key: string; label: string }

// Breite des ersten Schalters im Element; Grundlage für Abstände in Vielfachen der Schalterbreite.
export function buttonWidthOf(element: HTMLElement): number {
  return element.querySelector('button')?.getBoundingClientRect().width ?? 0
}

// Strg allein blendet die Bubbles erst nach dieser Verzögerung ein, damit Kurzbefehle wie Strg+C nicht flackern.
// Alt bleibt außen vor: es dient der Zeicheneingabe (etwa "[" auf dem Mac) und löst keine Bubbles aus.
const SHOW_DELAY = 500
const POPUP_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'

// Sichtbar heißt: eine Fläche, die im Fenster liegt (eingeklappte oder ausgefahrene Seitenleisten zählen nicht).
export function isVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < window.innerWidth && rect.top < window.innerHeight
}

export function firstVisible(selector: string): HTMLElement | null {
  return Array.from(document.querySelectorAll<HTMLElement>(selector))
    .find(element => !(element as HTMLButtonElement).disabled && isVisible(element)) ?? null
}

// Erreichbar heißt: sichtbar und nicht von einer anderen Fläche verdeckt (etwa vom Scrim einer ausgefahrenen Seitenleiste).
function isReachable(element: HTMLElement): boolean {
  if (!isVisible(element)) return false
  const rect = element.getBoundingClientRect()
  const hit = document.elementFromPoint(
    Math.max(0, Math.min(rect.left + 8, window.innerWidth - 1)),
    Math.max(0, Math.min(rect.top + 8, window.innerHeight - 1)),
  )
  return !!hit && element.contains(hit)
}

// Fokussiert das erste sichtbare Element; die Selektoren werden der Reihe nach geprüft (Bevorzugung).
// Ist es ein Menü-Schalter, öffnet sich das Menü gleich (siehe focusAndOpen).
export function focusFirst(...selectors: string[]): boolean {
  for (const selector of selectors) {
    const element = firstVisible(selector)
    if (element) {
      focusAndOpen(element)
      return true
    }
  }
  return false
}

// Betätigt das erste sichtbare Element direkt; für Bereiche mit nur einem Schalter ohne weiteren Tastendruck.
export function activateFirst(...selectors: string[]): boolean {
  for (const selector of selectors) {
    const element = firstVisible(selector)
    if (element) {
      element.click()
      return true
    }
  }
  return false
}

// Gruppen von Schaltern, in denen Links/rechts zum Nachbarn führt: Container und die Schalter darin.
const GROUPS: [string, string][] = [
  ['.tabbar', '[role="tab"], .history-popup-trigger, .mobile-file-tabs-trigger'],
  ['.sidebar-bottom', 'button'],
  ['.tree-actions', 'button'],
  ['.format-toolbar, .mobile-format-toolbar, .floating-tools', 'button:not(.toolbar-scroll-arrow)'],
]

// Die Schalter der Gruppe, in der element liegt, samt Position von element darin.
function groupOf(element: HTMLElement): { items: HTMLElement[]; index: number } | null {
  for (const [container, selector] of GROUPS) {
    const root = element.closest<HTMLElement>(container)
    if (!root) continue
    const items = Array.from(root.querySelectorAll<HTMLElement>(selector))
      .filter(item => !(item as HTMLButtonElement).disabled && isVisible(item))
    return { items, index: items.indexOf(element) }
  }
  return null
}

// Pfeiltasten innerhalb einer Gruppe von Schaltern (z. B. Reiterleiste, Leiste unter dem Baum): Links/rechts wandern
// durch die sichtbaren, bedienbaren Elemente der Auswahl (am Rand umlaufend), Home/End springen an Anfang/Ende.
export function moveGroupFocus(event: ReactKeyboardEvent<HTMLElement>, selector: string) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(selector))
    .filter(item => !(item as HTMLButtonElement).disabled && isVisible(item))
  const current = (event.target as HTMLElement).closest<HTMLElement>(selector)
  const index = current ? items.indexOf(current) : -1
  if (index < 0) return
  const last = items.length - 1
  const next = event.key === 'ArrowLeft' ? (index <= 0 ? last : index - 1)
    : event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
    : event.key === 'Home' ? 0 : last
  event.preventDefault()
  focusAndOpen(items[next])
}

function popupOpen(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>(POPUP_SELECTOR)).some(isVisible)
}

// Alle Elemente eines Bereichs, die Tab erreicht (tabindex -1 zählt nicht: roving Gruppen wie die Werkzeugleiste
// haben nur einen Tab-Stopp). Die Reihenfolge ist die des Dokuments.
function areaTabStops(members: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(`:is(${members}) button:not(:disabled), :is(${members}) [href], :is(${members}) input:not(:disabled), :is(${members}) select:not(:disabled), :is(${members}) textarea:not(:disabled), :is(${members}) [tabindex]`))
    .filter(element => element.tabIndex >= 0 && isVisible(element))
}

// Tastatursteuerung der Bereiche. Strg+Ziffer fokussiert den Bereich, Escape aus einem Bereich geht zurück in den Editor.
// Tab und Shift+Tab bleiben im Bereich und laufen am Rand um. Während ein Popup oder Dialog offen ist, greift nichts davon;
// Escape schließt dann das Popup über seinen eigenen Handler.
export function useAreaKeyboard(areas: KeyArea[], returnToEditor: () => void, tabTrap = true): AreaBubble[] {
  const areasRef = useRef(areas)
  areasRef.current = areas
  const returnRef = useRef(returnToEditor)
  returnRef.current = returnToEditor
  const tabTrapRef = useRef(tabTrap)
  tabTrapRef.current = tabTrap
  const [bubbles, setBubbles] = useState<AreaBubble[]>([])

  useEffect(() => {
    let timer: number | undefined
    const clearTimer = () => {
      if (timer !== undefined) window.clearTimeout(timer)
      timer = undefined
    }
    const hide = () => {
      clearTimer()
      setBubbles(current => current.length ? [] : current)
    }
    const show = () => {
      timer = undefined
      if (popupOpen()) return
      setBubbles(areasRef.current.flatMap(area => {
        const frame = area.frame()
        if (!frame || !isReachable(frame)) return []
        return [{ key: area.key, label: `${t('Strg')} + ${area.key}${area.hint ? ` · ${area.hint}` : ''}`, ...area.anchor(frame.getBoundingClientRect(), frame) }]
      }))
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // Alt gehört zur Zeicheneingabe; wird es gedrückt (auch zusammen mit Strg), verschwinden die Bubbles und nichts wird ausgelöst.
      if (event.altKey) return hide()
      if (event.key === 'Control') {
        // Wiederholte Ereignisse der gehaltenen Taste zählen nicht.
        if (!event.repeat && timer === undefined) timer = window.setTimeout(show, SHOW_DELAY)
        return
      }
      // Die Bubbles bleiben, solange Strg gehalten wird, auch während einer Tastenkombination mit Ziffer.
      if (event.key === 'Escape') {
        const active = document.activeElement
        if (!(active instanceof HTMLElement) || popupOpen()) return
        if (active.matches('input, textarea, select, [contenteditable="true"]')) return
        if (!areasRef.current.some(area => area.members && active.closest(area.members))) return
        event.preventDefault()
        event.stopPropagation()
        returnRef.current()
        return
      }
      // Tab wandert nur durch die Elemente des Bereichs, in dem der Fokus liegt; am Rand geht es am anderen Ende weiter.
      // Der erste passende Bereich gewinnt (Seitenleiste und Reiterleiste überschneiden sich). Ausgeschaltet bleibt Tab nativ.
      if (event.key === 'Tab') {
        if (!tabTrapRef.current || event.altKey || event.ctrlKey || event.metaKey || popupOpen()) return
        const active = document.activeElement
        if (!(active instanceof HTMLElement)) return
        const area = areasRef.current.find(candidate => candidate.members && active.closest(candidate.members))
        if (!area?.members) return
        const stops = areaTabStops(area.members)
        if (!stops.length) return
        const index = stops.indexOf(active)
        const next = index < 0 ? (event.shiftKey ? stops[stops.length - 1] : stops[0])
          : stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]
        event.preventDefault()
        next.focus()
        return
      }
      // Links/rechts in einem Popup, das von einem Schalter einer Gruppe geöffnet wurde: Popup schließen, Nachbarn fokussieren.
      if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        const active = document.activeElement
        // Schon behandelt (etwa vom Werkzeugleisten-Handler, der das Menü des neuen Schalters eben erst geöffnet hat)?
        if (event.defaultPrevented) return
        const trigger = currentPopupTrigger()
        if (!trigger || !(active instanceof HTMLElement) || !active.closest('[role="menu"], [role="listbox"]')) return
        const row = toolbarRowOf(trigger)
        const group = row ? { items: row, index: row.indexOf(trigger as HTMLButtonElement) } : groupOf(trigger)
        if (!group || group.index < 0 || group.items.length < 2) return
        const count = group.items.length
        const step = event.key === 'ArrowRight' ? 1 : -1
        event.preventDefault()
        event.stopPropagation()
        // Escape schließt das Popup über dessen eigenen Handler; danach wandert der Fokus zum Nachbarn.
        active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        focusAndOpen(group.items[(group.index + step + count) % count])
        return
      }
      // Strg ohne Umschalt- oder Meta-Taste (Alt ist oben bereits ausgeschlossen).
      if (event.metaKey || event.shiftKey || !event.ctrlKey) return
      // Eine Ziffer kann mehreren Bereichen gehören, die sich gegenseitig ausschließen (etwa Seitenleiste und Menü anheften); gewinnt der erste erreichbare.
      const match = /^(?:Digit|Numpad)(\d)$/.exec(event.code) ?? /^Key([A-Z])$/.exec(event.code)
      const candidates = match ? areasRef.current.filter(candidate => candidate.key === match[1]) : []
      if (!candidates.length || popupOpen()) return
      for (const area of candidates) {
        const frame = area.frame()
        if (!frame || !isReachable(frame)) continue
        if (area.focus()) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Control') hide()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', hide)
    return () => {
      clearTimer()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', hide)
    }
  }, [])

  return bubbles
}

// Die Bubbles liegen über allem im Dokument, damit sie auch an Rändern von Seitenleisten und Leisten sichtbar bleiben.
export function AreaKeyBubbles({ bubbles }: { bubbles: AreaBubble[] }) {
  if (!bubbles.length) return null
  return createPortal(
    <>{bubbles.map(bubble => <span key={bubble.key} className="area-key-bubble" style={{ left: bubble.x, top: bubble.y, transform: BUBBLE_TRANSFORM[bubble.align] }} aria-hidden="true">{bubble.label}</span>)}</>,
    document.body,
  )
}
