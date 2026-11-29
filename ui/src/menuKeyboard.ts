import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'

// menuitem, menuitemcheckbox und menuitemradio gehören alle zur Menüsteuerung; Optionen (Listbox) ebenso.
const MENU_ITEM_SELECTOR = '[role^="menuitem"]:not(:disabled), [role="option"]:not(:disabled)'
// Die Werkzeugleisten des Editors: volle Leiste, mobile Leiste oder, ohne Leiste, die schwebenden Gruppen.
const TOOLBAR_SELECTOR = '.format-toolbar, .mobile-format-toolbar, .floating-tools'

// Pfeiltasten, Home/End und Tab innerhalb eines Menüs; Tab bleibt im Menü und läuft um, Escape schließt über den Menü-Handler.
export function moveMenuFocus(event: ReactKeyboardEvent<HTMLElement>) {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR))
  if (!items.length) return
  const index = items.indexOf(document.activeElement as HTMLElement)
  const last = items.length - 1
  let next: number | undefined
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      // Gruppen (role="group", etwa die Ausrichtungsreihe) sind eine Zeile: oben/unten überspringen sie, darin wandert nur links/rechts.
      // Am Ende bzw. Anfang der Liste bleibt der Fokus stehen, statt zum anderen Ende zu springen.
      const all = items.map((_, i) => i)
      const rows = all.filter(i => !items[i].closest('[role="group"]'))
      const pool = rows.length ? rows : all
      next = event.key === 'ArrowDown'
        ? pool.find(i => i > index)
        : [...pool].reverse().find(i => i < index)
      if (next === undefined) {
        event.preventDefault()
        return
      }
      break
    }
    case 'Home': next = 0; break
    case 'End': next = last; break
    case 'Tab': next = event.shiftKey ? (index <= 0 ? last : index - 1) : (index < 0 || index === last ? 0 : index + 1); break
    case 'ArrowLeft':
    case 'ArrowRight': {
      // Links/rechts wechselt nur innerhalb einer Gruppe des Menüs (etwa der Ausrichtungsreihe) und umläuft dort.
      const group = index < 0 ? null : items[index].closest('[role="group"]')
      if (!group) return
      const row = items.filter(item => group.contains(item))
      const column = row.indexOf(items[index])
      event.preventDefault()
      row[(column + (event.key === 'ArrowRight' ? 1 : -1) + row.length) % row.length].focus()
      return
    }
    default: return
  }
  event.preventDefault()
  items[next].focus()
  // Im Menü mit Rollbereich bleibt der gewählte Eintrag sichtbar, auch wenn der Browser beim Fokussieren nicht scrollt.
  items[next].scrollIntoView({block: 'nearest'})
}

// Tastatur im Farbpopup: Pfeile wandern durch alle bedienbaren Felder (Farbfelder, Eigene Farbe, Speichern, Checkbox, Buttons)
// wie in der Werkzeugleiste. Tab folgt der Reihenfolge im Dokument. Der Browser überspringt diese Felder je nach Plattform
// (Safari unter macOS ohne Tastatur-Vollzugriff), daher läuft beides hier selbst und bleibt im Popup.
const DIALOG_CONTROL_SELECTOR = 'button:not(:disabled), input:not(:disabled)'
export function moveDialogFocus(event: ReactKeyboardEvent<HTMLElement>) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(DIALOG_CONTROL_SELECTOR))
    .filter(control => !control.closest('.is-disabled'))
  if (event.key === 'Tab') {
    if (!controls.length) return
    const index = controls.indexOf(target)
    const last = controls.length - 1
    const next = event.shiftKey ? (index <= 0 ? last : index - 1) : (index < 0 || index === last ? 0 : index + 1)
    event.preventDefault()
    controls[next].focus()
    return
  }
  if (!ROW_KEYS.includes(event.key) || !controls.includes(target)) return
  event.preventDefault()
  nextInRows(layoutRows(controls), target, event.key)?.focus()
}

// Alle Buttons der Leiste; ausgeblendete Varianten (volle oder mobile Leiste) zählen nicht.
// Die runden Scroll-Pfeile der Leiste sind nur für die Maus gedacht und gehören nicht zur Tastatursteuerung.
function toolbarButtons(): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(TOOLBAR_SELECTOR))
    .flatMap(root => Array.from(root.querySelectorAll<HTMLButtonElement>('button:not(.toolbar-scroll-arrow)')))
}
const ROW_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
// Elemente in Zeilen wie auf dem Bildschirm: gleiche Oberkante bilden eine Zeile, jede Zeile von links nach rechts.
export function layoutRows<T extends HTMLElement>(elements: T[]): T[][] {
  const cells = elements
    .map(element => ({ element, rect: element.getBoundingClientRect() }))
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)
  const rows: { top: number; cells: typeof cells }[] = []
  for (const cell of cells) {
    const row = rows[rows.length - 1]
    if (row && Math.abs(row.top - cell.rect.top) < 4) row.cells.push(cell)
    else rows.push({ top: cell.rect.top, cells: [cell] })
  }
  return rows.map(row => row.cells.sort((a, b) => a.rect.left - b.rect.left).map(cell => cell.element))
}
function toolbarRows(): HTMLButtonElement[][] {
  return layoutRows(toolbarButtons().filter(button => !button.disabled && button.getClientRects().length > 0))
}
// Die sichtbare Zeile der Werkzeugleiste, in der ein Schalter liegt (über Container hinweg, z. B. linke und rechte schwebende Gruppe).
export function toolbarRowOf(element: HTMLElement): HTMLButtonElement[] | undefined {
  return toolbarRows().find(row => row.includes(element as HTMLButtonElement))
}
function centerX(element: HTMLElement): number {
  const rect = element.getBoundingClientRect()
  return rect.left + rect.width / 2
}
// Nächstes Ziel: links/rechts in der Zeile (am Rand umlaufend), oben/unten in die Nachbarzeile an der nächsten Spalte,
// Home/End an Anfang/Ende der Zeile.
export function nextInRows<T extends HTMLElement>(rows: T[][], target: T, key: string): T | undefined {
  const rowIndex = rows.findIndex(row => row.includes(target))
  if (rowIndex < 0) return undefined
  const row = rows[rowIndex]
  const column = row.indexOf(target)
  const last = row.length - 1
  switch (key) {
    case 'ArrowRight': return row[column === last ? 0 : column + 1]
    case 'ArrowLeft': return row[column <= 0 ? last : column - 1]
    case 'ArrowDown':
    case 'ArrowUp': {
      const other = rows[(rowIndex + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]
      if (other === row) return undefined
      const x = centerX(target)
      return other.reduce((best, element) => Math.abs(centerX(element) - x) < Math.abs(centerX(best) - x) ? element : best)
    }
    case 'Home': return row[0]
    case 'End': return row[last]
    default: return undefined
  }
}

// Schalter, die ein Menü oder Dialog-Popup öffnen. Per Tastatur angesteuert, öffnen sie es gleich mit.
// Ausnahmen (Farbschalter, Formate-Schalter der mobilen Leiste) tragen data-keyboard-no-open.
const POPUP_TRIGGER_SELECTOR = '[aria-haspopup="menu"], [aria-haspopup="dialog"]'
function clickPopupTrigger(element: HTMLElement) {
  if (element.matches(POPUP_TRIGGER_SELECTOR) && !element.hasAttribute('data-keyboard-no-open') && element.getAttribute('aria-expanded') !== 'true') element.click()
}
export function focusAndOpen<T extends HTMLElement>(element: T | null | undefined): T | null | undefined {
  if (!element) return element
  element.focus()
  clickPopupTrigger(element)
  return element
}

// Fokus in die Werkzeugleiste (Strg+3, siehe areaKeyboard): das zuletzt gewählte Werkzeug, sonst das erste.
// Nur markieren, ohne ein Menü zu öffnen.
export function focusToolbar(): boolean {
  const buttons = toolbarRows().flat()
  const target = buttons.find(button => button.tabIndex === 0) ?? buttons[0]
  target?.focus()
  return Boolean(target)
}

// Tab und Shift+Tab öffnen Menüs wie die Pfeiltasten. Der Browser setzt den Fokus selbst; das Flag gilt nur für den
// Fokuswechsel direkt nach dem Tab-Druck, damit eine Rückgabe des Fokus nach Escape kein Menü wieder öffnet.
let tabFocusPending = false
export function useTabOpensPopup() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') {
        tabFocusPending = false
        return
      }
      tabFocusPending = true
      window.setTimeout(() => { tabFocusPending = false })
    }
    const onFocusIn = (event: FocusEvent) => {
      if (!tabFocusPending) return
      tabFocusPending = false
      const target = event.target
      // Innerhalb eines Menüs regeln die Menü-Handler den Tab selbst.
      if (!(target instanceof HTMLElement) || target.closest('[role="menu"], [role="listbox"]')) return
      clickPopupTrigger(target)
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('focusin', onFocusIn)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('focusin', onFocusIn)
    }
  }, [])
}

// Tastatursteuerung der Werkzeugleiste. Links/rechts wandern in der Zeile,
// oben/unten wechseln die Zeile (in der Spalte am nächsten), Home/End springen an Anfang/Ende der Zeile.
// Escape geht über den globalen Bereichs-Handler zurück in den Editor.
// Roving-Tabindex: nur das zuletzt gewählte Werkzeug ist per Tab erreichbar, so bleibt die Leiste ein einziger Tab-Stopp.
export function useToolbarKeyboard() {
  const stopRef = useRef<HTMLButtonElement | null>(null)

  // Nach jedem Render prüfen: neue oder deaktivierte Werkzeuge verlieren sonst den Tab-Stopp.
  useEffect(() => {
    const buttons = toolbarButtons()
    let stop = stopRef.current
    if (!stop || !buttons.includes(stop) || stop.disabled) stop = buttons.find(button => !button.disabled) ?? null
    stopRef.current = stop
    for (const button of buttons) button.tabIndex = button === stop ? 0 : -1
  })

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof HTMLButtonElement) || !target.closest(TOOLBAR_SELECTOR)) return
      stopRef.current = target
      for (const button of toolbarButtons()) button.tabIndex = button === target ? 0 : -1
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target
      if (!(target instanceof HTMLButtonElement) || !target.closest(TOOLBAR_SELECTOR)) return
      if (!ROW_KEYS.includes(event.key)) return
      event.preventDefault()
      focusAndOpen(nextInRows(toolbarRows(), target, event.key))
    }
    window.addEventListener('focusin', onFocusIn)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])
}

// Tastatursteuerung für Popup-Menüs: Fokus beim Öffnen auf den ersten Eintrag und Rückgabe des Fokus
// an das auslösende Element beim Schließen. Escape schließt weiterhin über den jeweiligen Menü-Handler.
// Schalter, der das gerade offene Popup geöffnet hat; Links/rechts im Popup wandert von ihm aus zum Nachbarn.
let openPopupTrigger: HTMLElement | null = null
export function currentPopupTrigger(): HTMLElement | null {
  return openPopupTrigger?.isConnected ? openPopupTrigger : null
}

// instance wechselt, wenn ein Menü mit demselben Container einen anderen Schalter öffnet (etwa Pfeiltasten von einer
// Gruppe der mobilen Leiste zur nächsten). Ohne das bliebe open unverändert, der Fokus bliebe am Schalter.
export function useMenuKeyboard(menuRef: RefObject<HTMLElement>, open: boolean, ready = true, instance?: unknown) {
  const returnFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (open) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      openPopupTrigger = returnFocusRef.current
      return
    }
    const target = returnFocusRef.current
    returnFocusRef.current = null
    openPopupTrigger = null
    // Nur zurückgeben, wenn der Fokus beim Entfernen des Menüs verloren ging; eine Aktion darf ihren eigenen Fokus setzen.
    if (target && target.isConnected && (!document.activeElement || document.activeElement === document.body)) target.focus()
  }, [open, instance])

  useEffect(() => {
    const menu = menuRef.current
    if (!open || !ready || !menu || menu.contains(document.activeElement)) return
    menu.querySelector<HTMLElement>(MENU_ITEM_SELECTOR)?.focus()
  }, [menuRef, open, ready, instance])

  return moveMenuFocus
}
