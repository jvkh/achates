import { useEffect, useRef } from 'react'
import { layoutRows, nextInRows } from './menuKeyboard'

// Dialoge sind alle Flächen mit aria-modal. Popups ohne aria-modal (Menüs, Farbpopup) haben ihre eigene Steuerung.
const MODAL_SELECTOR = '[aria-modal="true"]'
// Escape betätigt den ausdrücklich markierten Abbruch-Schalter, sonst den Schließen-Knopf im Kopf.
const CANCEL_SELECTOR = '[data-dialog-cancel], header .icon-button'
const CLOSE_SELECTOR = 'header .icon-button'
const FOCUSABLE_SELECTOR = 'button:not(:disabled), [href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
// Menüs und Popups, die über dem Dialog liegen, behalten Tab und Pfeile für sich.
const POPUP_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"]:not([aria-modal="true"])'
const ARROW_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']

function openDialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)).filter(element => element.isConnected)
}

// Der jeweils oberste Dialog liegt zuletzt im Dokument.
function topDialog(): HTMLElement | null {
  const dialogs = openDialogs()
  return dialogs[dialogs.length - 1] ?? null
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter(element => element.getClientRects().length > 0 && !element.closest('.is-disabled, .is-inactive'))
}

// Erster Schalter des Dialogs ohne den Schließen-Knopf; ohne ihn bliebe der Fokus nach dem Öffnen am Rand.
function firstControl(dialog: HTMLElement): HTMLElement | undefined {
  const items = focusables(dialog)
  return items.find(item => !item.matches(CLOSE_SELECTOR)) ?? items[0]
}

function focusLost(): boolean {
  return !document.activeElement || document.activeElement === document.body
}

// Tastatursteuerung für alle Dialoge: Escape schließt den obersten Dialog, Tab bleibt darin, Pfeiltasten wechseln
// zwischen Schaltflächen, der Fokus geht beim Öffnen in den Dialog und beim Schließen zurück zum auslösenden Element.
// fallback behandelt Escape, wenn kein Dialog offen ist; liefert es true, gilt Escape als erledigt.
export function useDialogKeyboard(fallback: () => boolean) {
  const fallbackRef = useRef(fallback)
  fallbackRef.current = fallback

  useEffect(() => {
    let known: HTMLElement[] = []
    // Letztes Element außerhalb aller Dialoge; dorthin kehrt der Fokus beim Schließen zurück.
    let outside: HTMLElement | null = null
    const returns = new Map<HTMLElement, HTMLElement | null>()

    const sync = () => {
      const current = openDialogs()
      for (const dialog of current) {
        if (known.includes(dialog)) continue
        returns.set(dialog, outside)
        if (!dialog.contains(document.activeElement)) firstControl(dialog)?.focus()
      }
      const closed = known.filter(dialog => !current.includes(dialog))
      known = current
      if (!closed.length) return
      const top = current[current.length - 1]
      if (top) {
        if (focusLost()) firstControl(top)?.focus()
        return
      }
      const target = returns.get(closed[closed.length - 1])
      if (target?.isConnected && focusLost()) target.focus()
      for (const dialog of closed) returns.delete(dialog)
    }

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && !target.closest(MODAL_SELECTOR)) outside = target
    }

    const onKeyDown = (event: KeyboardEvent) => {
      // Bereits behandelt, etwa von einem Menü oder Auswahlfeld im Dialog.
      if (event.defaultPrevented) return
      const dialog = topDialog()

      if (event.key === 'Escape') {
        // Im Vollbild beendet der Browser den Modus selbst.
        if (document.fullscreenElement) return
        if (!dialog) {
          if (fallbackRef.current()) event.preventDefault()
          return
        }
        const cancel = dialog.querySelector<HTMLElement>(CANCEL_SELECTOR)
        if (!cancel) return
        event.preventDefault()
        // Ein gesperrter Schalter (etwa während eines Speichervorgangs) reagiert nicht; Escape bleibt dann wirkungslos.
        cancel.click()
        return
      }

      if (!dialog) return
      const active = document.activeElement
      // Ein Menü oder Popup über dem Dialog steuert Tab selbst.
      if (active instanceof HTMLElement && active.closest(POPUP_SELECTOR) && !active.closest(MODAL_SELECTOR)) return

      if (event.key === 'Tab') {
        const items = focusables(dialog)
        if (!items.length) return
        const index = items.indexOf(active as HTMLElement)
        const last = items.length - 1
        if (index < 0) {
          event.preventDefault()
          ;(event.shiftKey ? items[last] : items[0]).focus()
        } else if (event.shiftKey && index === 0) {
          event.preventDefault()
          items[last].focus()
        } else if (!event.shiftKey && index === last) {
          event.preventDefault()
          items[0].focus()
        }
        return
      }

      // Pfeile wechseln nur zwischen Schaltflächen; Texteingaben und Auswahlfelder behalten ihre Pfeiltasten.
      if (!ARROW_KEYS.includes(event.key)) return
      const target = event.target
      if (!(target instanceof HTMLButtonElement) || !dialog.contains(target) || target.closest(POPUP_SELECTOR)) return
      const rows = layoutRows(focusables(dialog).filter((item): item is HTMLButtonElement => item instanceof HTMLButtonElement))
      const next = nextInRows(rows, target, event.key)
      if (!next) return
      event.preventDefault()
      next.focus()
    }

    const observer = new MutationObserver(sync)
    observer.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('focusin', onFocusIn)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      observer.disconnect()
      window.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
