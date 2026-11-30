import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, House, Monitor, Search, X } from 'lucide-react'
import { t } from './i18n'
import { MarkdownCanvasViewer, type ExtendedMarkdownOptions, type RuleStyle } from './MarkdownCanvasEditor'
import { attachReaderDragScroll } from './readerDragScroll'
import { attachReaderScrollIndicator } from './readerScrollIndicator'
import './helpView.css'

// Die Anwendungshilfe ist ein Archiv aus Markdown-Dateien unter server/help-content/, ausgeliefert nur über /api/help für angemeldete Nutzer. Sie erscheint nirgends als Archiv der Oberfläche.
// Die Datei help.json legt Titel und Reihenfolge fest. Seiten verlinken sich mit relativen Links wie [Dateibaum](dateibaum.md)
// oder mit Wiki-Links wie [[Dateibaum]].

type HelpPage = { file: string; title: string; description?: string }
type HelpManifest = { title: string; pages: HelpPage[] }
// Verlauf der besuchten Seiten wie im Lesemodus: Pfeile und Knöpfe blättern darin, der Browserverlauf bleibt synchron.
type HelpHistory = { entries: string[]; index: number }

const API_HELP = '/api/help'
const START_FILE = 'index.md'
const RULE_STYLES: { equals: RuleStyle; hyphens: RuleStyle; asterisks: RuleStyle } = { equals: 'double', hyphens: 'single', asterisks: 'single' }
// In der Hilfe sind alle Erweiterungen eingeschaltet, damit jede Beschreibung im Beispiel zu sehen ist.
const EXTENDED: ExtendedMarkdownOptions = {
  indentation: true, headingTabs: true, callouts: true, columns: true, imageExtras: true, alignment: true,
  superSub: true, ownLineReturn: false, textColors: true, calloutOpenFromTitle: true, calloutOpenFromBelow: true,
}

const slugOf = (file: string) => file.replace(/\.md$/i, '')
const slugFromLocation = () => decodeURIComponent(window.location.hash.replace(/^#/, ''))
const noop = () => {}

// Hilfeseite (Route /help): eigene Browserseite im Lesemodus, ohne Anmeldung und ohne Zugriff auf den Vault.
export function HelpView() {
  const [manifest, setManifest] = useState<HelpManifest | null>(null)
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [history, setHistory] = useState<HelpHistory>(() => ({ entries: [slugFromLocation()], index: 0 }))
  const [boundary, setBoundary] = useState<{ side: 'start' | 'end' } | null>(null)
  const slug = history.entries[history.index] ?? ''
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  // Sprungwunsch zum ersten Vorkommen des Suchbegriffs auf der gewählten Seite.
  const [jump, setJump] = useState<{ path: string; offset: number; token: number } | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [scrollPosition, setScrollPosition] = useState(0)
  const [scrollPositionVisible, setScrollPositionVisible] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const theme = new URLSearchParams(window.location.search).get('theme') === 'midnight' ? 'midnight' : 'cloud'

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        // Die Hilfe liegt nicht öffentlich auf dem Webserver; nur angemeldete Nutzer bekommen sie über die API.
        const response = await fetch(API_HELP, { credentials: 'same-origin' })
        if (response.status === 401) {
          if (!cancelled) setError(t('Bitte zuerst in achates anmelden, dann die Hilfe öffnen.'))
          return
        }
        if (!response.ok) throw new Error(`help ${response.status}`)
        const data = (await response.json()) as { manifest: HelpManifest; pages: Record<string, string> }
        if (!cancelled) {
          setManifest(data.manifest)
          setTexts(data.pages)
        }
      } catch {
        if (!cancelled) setError(t('Die Hilfe konnte nicht geladen werden.'))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Browser-Zurück und -Vor fügen sich in den Verlauf ein; Adressen außerhalb des Verlaufs hängen sich an.
  useEffect(() => {
    const onPopState = () => {
      const target = slugFromLocation()
      setHistory(current => {
        if (current.entries[current.index] === target) return current
        if (current.entries[current.index - 1] === target) return { ...current, index: current.index - 1 }
        if (current.entries[current.index + 1] === target) return { ...current, index: current.index + 1 }
        const entries = [...current.entries.slice(0, current.index + 1), target]
        return { entries, index: entries.length - 1 }
      })
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // Die Grenzmarke verschwindet nach kurzer Zeit wieder.
  useEffect(() => {
    if (!boundary) return
    const timer = window.setTimeout(() => setBoundary(null), 1400)
    return () => window.clearTimeout(timer)
  }, [boundary])

  useEffect(() => {
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => document.removeEventListener('fullscreenchange', onFullscreen)
  }, [])

  // Ziehen mit der Maus, wie im Lesemodus der App.
  useEffect(() => attachReaderDragScroll(), [])

  const pages = useMemo(() => manifest?.pages ?? [], [manifest])
  // Unbekannte Adressen zeigen die Startseite.
  const current = slug ? pages.find(page => slugOf(page.file) === slug) : undefined
  const currentFile = current?.file ?? START_FILE
  const showStart = currentFile === START_FILE
  const pageReady = texts[currentFile] !== undefined
  // Die Verlaufsknöpfe erscheinen, sobald eine Seite geladen ist, wie im Lesemodus der App.
  const showReaderNav = pageReady

  // Der Lesebereich wird je Seite neu gerendert (key), deshalb bindet sich der Indikator an jede Seite neu.
  useEffect(() => {
    setScrollPositionVisible(false)
    const canvas = mainRef.current?.querySelector<HTMLElement>('.reader-canvas')
    if (!canvas) return
    return attachReaderScrollIndicator(canvas, {
      onPosition: setScrollPosition,
      onVisible: setScrollPositionVisible,
    })
  }, [currentFile, pageReady])

  // Seitenwechsel über den Verlauf, damit Zurück und Vor im Browser funktionieren.
  const go = (target: string, newTab = false) => {
    const url = target ? `${window.location.pathname}#${encodeURIComponent(target)}` : window.location.pathname
    if (newTab) {
      window.open(url, '_blank', 'noopener')
      return
    }
    setSearchOpen(false)
    if (target === slug) return
    window.history.pushState(null, '', url)
    setHistory(current => {
      const entries = [...current.entries.slice(0, current.index + 1), target]
      return { entries, index: entries.length - 1 }
    })
  }

  // Blättert eine Seite zurück (-1) oder vor (1). Am Anfang oder Ende des Verlaufs erscheint eine Grenzmarke.
  const navigate = useCallback((direction: -1 | 1) => {
    const target = history.index + direction
    if (target < 0 || target >= history.entries.length) {
      setBoundary({ side: direction < 0 ? 'start' : 'end' })
      return
    }
    setBoundary(null)
    window.history.go(direction)
  }, [history])

  // Escape schließt den Suchdialog.
  useEffect(() => {
    if (!searchOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSearchOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [searchOpen])

  // Pfeiltasten blättern wie im Lesemodus, solange kein Eingabefeld aktiv ist.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.altKey || event.ctrlKey || event.metaKey || searchOpen) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input,textarea,select'))) return
      event.preventDefault()
      navigate(event.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigate, searchOpen])

  // Öffnet einen Suchtreffer und scrollt auf das erste Vorkommen des Suchbegriffs (Seitenanfang, wenn nur der Titel passt).
  const openSearchResult = (file: string) => {
    const needle = query.trim().toLocaleLowerCase()
    const offset = needle ? Math.max(0, (texts[file] ?? '').toLocaleLowerCase().indexOf(needle)) : 0
    setJump(current => ({ path: file, offset, token: (current?.token ?? 0) + 1 }))
    go(slugOf(file))
  }

  // Der Sprungwunsch gilt nur für einen Aufruf; danach wird er gelöscht, damit Zurück/Vor nicht erneut springen.
  useEffect(() => {
    if (jump) setJump(null)
  }, [jump])

  const openLink = (path: string, newTab = false) => {
    const file = pages.find(page => page.file === path)?.file ?? (path === START_FILE ? START_FILE : '')
    if (file) go(slugOf(file), newTab)
  }

  const openWikiLink = (target: string, _fromPath: string, newTab: boolean) => {
    // Anker innerhalb einer Seite werden nicht unterstützt; sie lassen die Seite unverändert.
    if (target.startsWith('#')) return
    const key = target.trim().toLocaleLowerCase()
    const page = pages.find(item => slugOf(item.file).toLocaleLowerCase() === key || item.title.toLocaleLowerCase() === key)
    if (page) go(slugOf(page.file), newTab)
  }

  const results = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    if (!needle) return []
    return pages.filter(page => page.title.toLocaleLowerCase().includes(needle) || (texts[page.file] ?? '').toLocaleLowerCase().includes(needle))
  }, [query, pages, texts])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {})
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }

  return (
    <main ref={mainRef} className={`reader-mode help-mode${current || showStart ? '' : ' is-reader-landing'}`}>
      {!fullscreen && (
        <header className="reader-header">
          <span className="reader-brand reader-archive-symbol"><img className="help-symbol" src="/favicon.png" alt="" /></span>
          <div className="reader-heading">
            <div className="reader-document-title">
              <button type="button" className="reader-archive-name" onClick={() => go('')}><strong>{manifest?.title ?? t('Hilfe')}</strong></button>
              {current && !showStart && <span className="help-page-title"> · {current.title}</span>}
            </div>
          </div>
          <div className="reader-actions">
            <button type="button" data-hint={t('Startseite')} aria-label={t('Startseite')} onClick={() => go('')}><House size={17} /></button>
            <button type="button" data-hint={t('Seite suchen')} aria-label={t('Seite suchen')} aria-pressed={searchOpen} onClick={() => setSearchOpen(open => !open)}><Search size={17} /></button>
            <button type="button" data-hint={fullscreen ? t('Vollbild beenden') : t('Im Vollbild lesen')} aria-label={fullscreen ? t('Vollbild beenden') : t('Im Vollbild lesen')} aria-pressed={fullscreen} onClick={toggleFullscreen}><Monitor size={17} /></button>
            <button type="button" data-hint={t('Schließen')} aria-label={t('Schließen')} onClick={() => window.close()}><X size={17} /></button>
          </div>
        </header>
      )}
      {searchOpen && (
        <div className="options-modal-backdrop file-search-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setSearchOpen(false) }}>
          <section className="file-search-dialog help-search-dialog" role="dialog" aria-modal="true" aria-labelledby="help-search-title">
            <header className="metadata-dialog-header">
              <div>
                <h2 id="help-search-title">{t('Seite suchen')}</h2>
                <p>{t('Suche in Titel und Inhalt der Hilfeseiten.')}</p>
              </div>
              <button className="icon-button" type="button" aria-label={t('Schließen')} onClick={() => setSearchOpen(false)}><X size={17} /></button>
            </header>
            <form className="file-search-form" onSubmit={event => { event.preventDefault(); if (results[0]) openSearchResult(results[0].file) }}>
              <label className="metadata-field">
                {t('Suchbegriff')}
                <input type="search" autoFocus value={query} placeholder={t('Begriff eingeben …')} onChange={event => setQuery(event.target.value)} />
              </label>
            </form>
            <div className="file-search-results" aria-live="polite">
              {!query.trim()
                ? <div className="image-picker-empty">{t('Gib einen Suchbegriff ein.')}</div>
                : results.length
                  ? results.map(page => (
                    <button type="button" className="file-search-result" key={page.file} onClick={() => openSearchResult(page.file)}>
                      <span><strong>{page.title}</strong>{page.description && <small>{page.description}</small>}</span>
                    </button>
                  ))
                  : <div className="image-picker-empty">{t('Keine Treffer gefunden.')}</div>}
            </div>
          </section>
        </div>
      )}
      {error && <p className="help-error" role="alert">{error}</p>}
      {(current || showStart) && pageReady && (
        <MarkdownCanvasViewer
          key={currentFile}
          content={texts[currentFile]}
          path={currentFile}
          className="reader-canvas"
          onChange={noop}
          onOpenNote={openLink}
          onWikiLink={openWikiLink}
          ruleStyles={RULE_STYLES}
          headingRequest={jump?.path === currentFile ? jump : null}
          jumpOnMount
          extendedMarkdown={EXTENDED}
          themeKey={theme}
        />
      )}
      {showReaderNav && history.index > 0 && (
        <button type="button" className="reader-history-arrow reader-history-arrow-left" aria-label={t('Vorherige Seite')} data-hint={t('Vorherige Seite')} onClick={() => navigate(-1)}><ChevronLeft size={46} strokeWidth={1.5} /></button>
      )}
      {showReaderNav && history.index < history.entries.length - 1 && (
        <div className="reader-forward-stack"><button type="button" className="reader-back-button reader-forward-button" aria-label={t('Weiter')} data-hint={t('Eine Seite weiter')} onClick={() => navigate(1)}><ChevronRight size={16} /></button></div>
      )}
      {showReaderNav && history.index > 0 && (
        <div className="reader-nav-stack"><button type="button" className="reader-back-button" aria-label={t('Zurück')} data-hint={t('Eine Seite zurück')} onClick={() => navigate(-1)}><ChevronLeft size={16} /></button></div>
      )}
      {boundary && (
        <div className={`reader-history-boundary reader-history-boundary-${boundary.side}`} role="status" aria-label={boundary.side === 'start' ? t('Anfang der Historie') : t('Ende der Historie')} data-hint={boundary.side === 'start' ? t('Anfang der Historie') : t('Ende der Historie')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={boundary.side === 'start' ? 'M6 5v14M18 5l-9 7 9 7' : 'M18 5v14M6 5l9 7-9 7'} /></svg>
        </div>
      )}
      <div className={`reader-scroll-position${scrollPositionVisible ? ' is-visible' : ''}`} aria-hidden="true"><span>{scrollPosition}%</span><i><b style={{ top: `${scrollPosition}%` }} /></i></div>
    </main>
  )
}
