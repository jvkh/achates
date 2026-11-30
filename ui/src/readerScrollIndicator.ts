// Scrollindikator des Lesemodus, ohne React: Position in Prozent, sichtbar nach Mausrad, Scroll-Ziehen und Pfeil-, Bild- und Pos1/Ende-Tasten.
// Wird von der App (App.tsx) und der Anwendungshilfe (helpView.tsx) gemeinsam genutzt.

const VISIBLE_MS = 1500
const SCROLL_KEYS = ['Home', 'End', 'PageDown', 'PageUp', 'ArrowUp', 'ArrowDown']

export type ReaderScrollIndicatorOptions = {
  onPosition: (percent: number) => void
  onVisible: (visible: boolean) => void
  // Wird bei jeder Aktualisierung der Position aufgerufen, z. B. um die Verlaufsposition zu speichern.
  onScroll?: (canvas: HTMLElement) => void
}

// Bindet den Indikator an den Lesebereich. Liefert die Aufräumfunktion zurück.
export function attachReaderScrollIndicator(canvas: HTMLElement, options: ReaderScrollIndicatorOptions): () => void {
  let timer: number | null = null

  const update = () => {
    const range = canvas.scrollHeight - canvas.clientHeight
    options.onPosition(range > 0 ? Math.max(0, Math.min(100, Math.round((canvas.scrollTop / range) * 100))) : 0)
    options.onScroll?.(canvas)
  }
  const reveal = () => {
    update()
    options.onVisible(true)
    if (timer !== null) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      options.onVisible(false)
      timer = null
    }, VISIBLE_MS)
  }
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || Math.abs(event.deltaY) < 1) return
    const previous = canvas.scrollTop
    requestAnimationFrame(() => {
      if (Math.abs(canvas.scrollTop - previous) > 1) reveal()
    })
  }
  const onScroll = () => {
    update()
    if (document.body.classList.contains('is-scrolling-reader')) reveal()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (!SCROLL_KEYS.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input,textarea,select,button,a,[role=button]'))) return
    event.preventDefault()
    const previous = canvas.scrollTop
    const amount = event.key === 'ArrowUp' ? -42 : event.key === 'ArrowDown' ? 42 : event.key === 'PageUp' ? -canvas.clientHeight * 0.85 : event.key === 'PageDown' ? canvas.clientHeight * 0.85 : 0
    if (event.key === 'Home') canvas.scrollTo({ top: 0 })
    else if (event.key === 'End') canvas.scrollTo({ top: canvas.scrollHeight })
    else canvas.scrollBy({ top: amount })
    requestAnimationFrame(() => {
      update()
      if (Math.abs(canvas.scrollTop - previous) > 1) reveal()
    })
  }

  update()
  canvas.addEventListener('wheel', onWheel, { passive: true })
  canvas.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('keydown', onKeyDown, true)
  return () => {
    canvas.removeEventListener('wheel', onWheel)
    canvas.removeEventListener('scroll', onScroll)
    document.removeEventListener('keydown', onKeyDown, true)
    if (timer !== null) window.clearTimeout(timer)
    timer = null
  }
}
