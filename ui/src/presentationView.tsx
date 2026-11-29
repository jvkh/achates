import { useEffect, useState, type ComponentProps } from 'react'
import { setLanguage, type Language } from './i18n'
import { MarkdownCanvasViewer, type EditorViewState } from './MarkdownCanvasEditor'

type ViewerProps = ComponentProps<typeof MarkdownCanvasViewer>

// Stand der Datei, den der Editor an das Präsentationsfenster schickt. Enthält alles, was die Darstellung braucht,
// damit das Fenster keine eigenen Anfragen an den Server stellt. Fold-Zustand und Scrollposition kommen aus dem Editor.
export type PresentationUpdate = Pick<ViewerProps, 'path' | 'content' | 'ruleStyles' | 'preserveBlankLines' | 'ligaturesEnabled' | 'italicMutedEnabled' | 'codeHighlightingEnabled' | 'codeFoldingEnabled' | 'extendedMarkdown' | 'themeKey'> & EditorViewState & {
  type: 'achates-present-update'
  language: Language
  readerCanvasWidth: number
}

const noop = () => {}

// Präsentationsfenster (Route /present): spiegelt den Editor für die gewählte Datei, ohne Titelzeile, Schaltflächen und Eingaben.
export function PresentationView() {
  const [update, setUpdate] = useState<PresentationUpdate | null>(null)

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.opener || event.origin !== window.location.origin) return
      const data = event.data as PresentationUpdate | undefined
      if (data?.type === 'achates-present-update') setUpdate(data)
    }
    window.addEventListener('message', onMessage)
    // Der Editor sendet den Stand erst nach diesem Signal, sonst ginge die erste Nachricht beim Laden verloren.
    window.opener?.postMessage({ type: 'achates-present-ready' }, window.location.origin)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    if (!update) return
    setLanguage(update.language)
    document.documentElement.dataset.theme = update.themeKey || 'cloud'
    document.documentElement.style.setProperty('--reader-canvas-width', `${update.readerCanvasWidth}%`)
  }, [update])

  if (!update) return <main className="reader-mode presentation-mode" />

  return (
    <main className="reader-mode presentation-mode">
      <MarkdownCanvasViewer
        content={update.content}
        path={update.path}
        className="reader-canvas"
        onChange={noop}
        onOpenNote={noop}
        ruleStyles={update.ruleStyles}
        preserveBlankLines={update.preserveBlankLines}
        ligaturesEnabled={update.ligaturesEnabled}
        italicMutedEnabled={update.italicMutedEnabled}
        codeHighlightingEnabled={update.codeHighlightingEnabled}
        codeFoldingEnabled={update.codeFoldingEnabled}
        extendedMarkdown={update.extendedMarkdown}
        themeKey={update.themeKey}
        foldedKeys={update.foldedKeys}
        scrollAnchor={update.scroll}
        interactive={false}
      />
    </main>
  )
}
