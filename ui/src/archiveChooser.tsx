import { useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
import { t } from './i18n'
import { MarkdownCanvasViewer } from './MarkdownCanvasEditor'

export type ArchiveTile = { name: string; title: string; symbol: ReactNode }

// Startdialog im Lesemodus unter „/“: Kacheln der Archive, die der Benutzer lesen darf.
export function ArchiveChooserDialog({ archives, notice }: { archives: ArchiveTile[]; notice: string }) {
  return <div className="options-modal-backdrop archive-chooser-backdrop" role="presentation">
    <section className="archive-chooser" role="dialog" aria-modal="true" aria-labelledby="archive-chooser-title">
      <header><h2 id="archive-chooser-title">{t('Archiv auswählen')}</h2></header>
      {notice && <p className="archive-chooser-notice" role="alert">{notice}</p>}
      {archives.length === 0
        ? <p className="archive-chooser-empty">{t('Für dich sind noch keine Archive freigegeben.')}</p>
        : <ul className="archive-chooser-tiles">
          {archives.map(archive => <li key={archive.name}>
            <a className="archive-chooser-tile" href={`/${encodeURIComponent(archive.name)}`}>
              <span className="archive-chooser-symbol" aria-hidden="true">{archive.symbol}</span>
              <strong>{archive.title}</strong>
            </a>
          </li>)}
        </ul>}
    </section>
  </div>
}

type ViewerProps = ComponentProps<typeof MarkdownCanvasViewer>

// Wie der Scrollindikator des Lesemodus: zeigt die Position in Prozent und blendet sich nach dem Scrollen wieder aus.
const SCROLL_INDICATOR_MS = 1500

function useScrollIndicator(frameRef: RefObject<HTMLDivElement | null>, notePath: string) {
  const [position, setPosition] = useState(0)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const canvas = frameRef.current?.querySelector<HTMLElement>('.archive-document-canvas')
    if (!canvas) return
    let timer: number | null = null

    const update = () => {
      const range = canvas.scrollHeight - canvas.clientHeight
      setPosition(range > 0 ? Math.max(0, Math.min(100, Math.round(canvas.scrollTop / range * 100))) : 0)
    }
    const reveal = () => {
      update()
      setVisible(true)
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => { setVisible(false); timer = null }, SCROLL_INDICATOR_MS)
    }
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || Math.abs(event.deltaY) < 1) return
      const previous = canvas.scrollTop
      requestAnimationFrame(() => { if (Math.abs(canvas.scrollTop - previous) > 1) reveal() })
    }
    const onScroll = () => {
      update()
      if (document.body.classList.contains('is-scrolling-reader')) reveal()
    }

    update()
    canvas.addEventListener('wheel', onWheel, { passive: true })
    canvas.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('scroll', onScroll)
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [frameRef, notePath])

  return { position, visible }
}

// Datei des Archivs, die über den Archivtitel im Lesemodus angezeigt wird. Gerendert wie im Editor (Canvas-Viewer),
// damit Callouts, Diagramme und Codeblöcke wie im Lesemodus erscheinen.
export function ArchiveDocumentDialog({ title, notePath, markdown, viewer, onClose }: { title: string; notePath: string; markdown: string; viewer: Omit<ViewerProps, 'content' | 'path' | 'className'>; onClose: () => void }) {
  const frameRef = useRef<HTMLDivElement>(null)
  const { position, visible } = useScrollIndicator(frameRef, notePath)
  return <div className="options-modal-backdrop archive-document-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="archive-document" role="dialog" aria-modal="true" aria-labelledby="archive-document-title">
      <header className="metadata-dialog-header">
        <div><h2 id="archive-document-title">{title}</h2></div>
        <button className="icon-button" type="button" aria-label={t('Schließen')} onClick={onClose}><X size={17} /></button>
      </header>
      <div className="archive-document-frame" ref={frameRef}>
        <MarkdownCanvasViewer key={notePath} {...viewer} content={markdown} path={notePath} className="archive-document-canvas" />
        <div className={`reader-scroll-position${visible ? ' is-visible' : ''}`} aria-hidden="true"><span>{position}%</span><i><b style={{ top: `${position}%` }} /></i></div>
      </div>
    </section>
  </div>
}
