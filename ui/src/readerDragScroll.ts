// Ziehen mit der linken Maustaste im Lesebereich: Der Inhalt folgt dem Zeiger, gleitet nach dem Loslassen
// mit der Schwungkraft aus und federt an den Dokumenträndern gummiartig zurück.

const INTERACTIVE_SELECTOR = 'a,button,input,textarea,select,label,summary,[role=button],[contenteditable=true]'
const FRICTION_MS = 325 // Zeitkonstante des Auslaufens
const SPRING_OMEGA = 0.018 // Eigenfrequenz des Rückfederns in rad/ms
const SPRING_DAMPING = 0.9 // unter 1 federt der Inhalt leicht nach
const RUBBER_SLOPE = 0.55 // Anteil, mit dem der Inhalt über den Rand hinaus dem Zeiger folgt
const STOP_SPEED = 0.02 // px/ms, darunter ist der Auslauf beendet
const MAX_SPEED = 5 // px/ms
const SAMPLE_WINDOW_MS = 100

type Sample = { time: number; y: number }

const TAIL_CLASS = 'reader-overscroll-tail'

// Padding am Ende verlängert den scrollbaren Bereich in Chromium nicht, ein absolut positioniertes Element schon.
const ensureTail = (canvas: HTMLElement) => {
  const spacer = canvas.querySelector<HTMLElement>('.markdown-canvas-spacer')
  const content = canvas.querySelector<HTMLElement>('.markdown-canvas')
  if (!spacer || !content) return null
  let tail = spacer.querySelector<HTMLElement>(`:scope > .${TAIL_CLASS}`)
  if (!tail) {
    tail = document.createElement('div')
    tail.className = TAIL_CLASS
    tail.setAttribute('aria-hidden', 'true')
    spacer.appendChild(tail)
  }
  tail.style.top = `${content.offsetTop + content.offsetHeight}px`
  return tail
}

export function attachReaderDragScroll(): () => void {
  let canvas: HTMLElement | null = null
  let position = 0 // virtuelle Scrollposition, darf über die Ränder hinaus
  let velocity = 0 // px/ms
  let maxScroll = 0
  let pointerId: number | null = null
  let startY = 0
  let startPosition = 0
  let samples: Sample[] = []
  let frame: number | null = null
  let lastFrameTime = 0

  const resetOverscroll = (element: HTMLElement | null) => {
    element?.style.removeProperty('--reader-over-top')
    element?.querySelector(`.${TAIL_CLASS}`)?.remove()
  }

  const clampToRange = (value: number) => Math.min(maxScroll, Math.max(0, value))

  const render = () => {
    if (!canvas) return
    const top = clampToRange(position)
    const over = position - top
    const height = canvas.clientHeight
    // Gummieffekt: je weiter über den Rand, desto schwächer folgt der Inhalt dem Zeiger.
    // Kein transform: Eine Verschiebung nach oben würde den scrollbaren Bereich verkleinern und der Browser klemmt scrollTop zurück (Flackern).
    // Oben vergrößert das Padding den Abstand, unten verlängert ein Element am Dokumentende den scrollbaren Bereich.
    const shown = height > 0 ? height * (1 - 1 / (Math.abs(over) * RUBBER_SLOPE / height + 1)) : 0
    const overTop = over < 0 ? shown : 0
    const overBottom = over > 0 ? shown : 0
    canvas.style.setProperty('--reader-over-top', `${overTop}px`)
    const tail = ensureTail(canvas)
    if (tail) tail.style.height = `${overBottom}px`
    const scrollTo = top + overBottom
    if (canvas.scrollTop !== scrollTo) canvas.scrollTop = scrollTo
  }

  const stopGlide = () => {
    if (frame !== null) {
      cancelAnimationFrame(frame)
      frame = null
    }
  }

  const glide = (now: number) => {
    if (!canvas?.isConnected) {
      frame = null
      velocity = 0
      return
    }
    const dt = Math.min(32, now - lastFrameTime)
    lastFrameTime = now
    const over = position - clampToRange(position)
    if (over !== 0) {
      // Feder zurück an den Rand
      const acceleration = -(SPRING_OMEGA ** 2) * over - 2 * SPRING_DAMPING * SPRING_OMEGA * velocity
      velocity += acceleration * dt
    } else {
      velocity *= Math.exp(-dt / FRICTION_MS)
    }
    position += velocity * dt
    const settled = Math.abs(velocity) < STOP_SPEED && Math.abs(position - clampToRange(position)) < 0.5
    if (settled) {
      position = clampToRange(position)
      velocity = 0
      render()
      frame = null
      return
    }
    render()
    frame = requestAnimationFrame(glide)
  }

  const startGlide = () => {
    if (frame !== null) return
    lastFrameTime = performance.now()
    frame = requestAnimationFrame(glide)
  }

  // Nur im Ruhezustand ist die Layoutgröße ohne Überrollen-Transform messbar
  const measureIfIdle = () => {
    if (!canvas || pointerId !== null || frame !== null) return
    maxScroll = canvas.scrollHeight - canvas.clientHeight
    if (Math.abs(canvas.scrollTop - clampToRange(position)) > 1) {
      position = canvas.scrollTop
      velocity = 0
      render()
    }
  }

  const bind = (target: HTMLElement) => {
    if (canvas === target) return
    canvas?.removeEventListener('scroll', measureIfIdle)
    resetOverscroll(canvas)
    canvas = target
    canvas.addEventListener('scroll', measureIfIdle, { passive: true })
    position = target.scrollTop
    velocity = 0
    measureIfIdle()
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType !== 'mouse' || !(event.target instanceof Element)) return
    const target = event.target.closest<HTMLElement>('.reader-canvas')
    if (!target || event.target.closest(INTERACTIVE_SELECTOR)) return
    event.preventDefault()
    stopGlide()
    velocity = 0
    bind(target)
    measureIfIdle()
    pointerId = event.pointerId
    startY = event.clientY
    startPosition = position
    samples = [{ time: performance.now(), y: event.clientY }]
    document.body.classList.add('is-scrolling-reader')
  }

  const onPointerMove = (event: PointerEvent) => {
    if (pointerId === null || event.pointerId !== pointerId) return
    const now = performance.now()
    position = startPosition - (event.clientY - startY)
    render()
    samples = [...samples.filter(sample => now - sample.time <= SAMPLE_WINDOW_MS), { time: now, y: event.clientY }]
  }

  const onPointerUp = (event: PointerEvent) => {
    if (pointerId === null || event.pointerId !== pointerId) return
    pointerId = null
    document.body.classList.remove('is-scrolling-reader')
    const now = performance.now()
    const recent = samples.filter(sample => now - sample.time <= SAMPLE_WINDOW_MS)
    const first = recent[0]
    const last = recent[recent.length - 1]
    velocity = 0
    // Hält der Zeiger vor dem Loslassen an, gibt es keinen Schwung
    if (first && last && last.time > first.time && now - last.time < 80) {
      const pointerSpeed = (last.y - first.y) / (last.time - first.time)
      velocity = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, -pointerSpeed))
    }
    samples = []
    startGlide()
  }

  // Ein Mausrad-Scroll unterbricht den Auslauf und setzt das Überrollen zurück
  const onWheel = (event: WheelEvent) => {
    if (!canvas || pointerId !== null || frame === null) return
    if (!(event.target instanceof Node) || !canvas.contains(event.target)) return
    stopGlide()
    velocity = 0
    position = clampToRange(position)
    render()
  }

  window.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('wheel', onWheel, { passive: true })

  return () => {
    window.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    window.removeEventListener('wheel', onWheel)
    stopGlide()
    document.body.classList.remove('is-scrolling-reader')
    canvas?.removeEventListener('scroll', measureIfIdle)
    resetOverscroll(canvas)
  }
}
