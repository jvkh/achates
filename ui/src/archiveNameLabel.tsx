import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

// Shows the active archive name and its symbol above the file tree. The font shrinks from 15px
// down to 13px to fit the available width; if it still does not fit, the name is
// cut and "..." is appended.
const MAX_FONT_SIZE = 15
const MIN_FONT_SIZE = 13
const FONT_STEP = 0.5
const ELLIPSIS = '...'

type Fit = { text: string; fontSize: number }
type MeasureText = (text: string, fontSize: number) => number

const truncate = (name: string, keep: number) => `${name.slice(0, keep).trimEnd()}${ELLIPSIS}`

export function fitArchiveName(name: string, available: number, measureText: MeasureText): Fit {
  for (let fontSize = MAX_FONT_SIZE; fontSize >= MIN_FONT_SIZE; fontSize -= FONT_STEP) {
    if (measureText(name, fontSize) <= available) return { text: name, fontSize }
  }
  // Largest prefix whose "..." variant still fits at the minimum size.
  let low = 0
  let high = name.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (measureText(truncate(name, middle), MIN_FONT_SIZE) <= available) low = middle
    else high = middle - 1
  }
  return { text: truncate(name, low), fontSize: MIN_FONT_SIZE }
}

let measureContext: CanvasRenderingContext2D | null | undefined

export function ArchiveNameLabel({ name, icon }: { name: string; icon?: ReactNode }) {
  // The text span is measured, not the row, so padding and the symbol do not count as available width.
  const ref = useRef<HTMLSpanElement>(null)
  const [fit, setFit] = useState<Fit>({ text: name, fontSize: MAX_FONT_SIZE })

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    let active = true

    const update = () => {
      if (!active) return
      const style = getComputedStyle(element)
      if (measureContext === undefined) measureContext = document.createElement('canvas').getContext('2d')
      const measureText: MeasureText = (text, fontSize) => {
        if (!measureContext) return text.length * fontSize * 0.6
        measureContext.font = `${style.fontStyle} ${style.fontWeight} ${fontSize}px ${style.fontFamily}`
        return measureContext.measureText(text).width
      }
      const next = fitArchiveName(name, element.clientWidth, measureText)
      setFit(current => (current.text === next.text && current.fontSize === next.fontSize ? current : next))
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    // Web fonts may load after the first measurement; measure again once they are ready.
    void document.fonts?.ready.then(update)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [name])

  return (
    <div className="tree-archive-name" title={name}>
      {icon && <span className="tree-archive-icon" aria-hidden="true">{icon}</span>}
      <span ref={ref} className="tree-archive-title" style={{ fontSize: fit.fontSize }}>
        {fit.text}
      </span>
    </div>
  )
}
