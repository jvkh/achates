import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, LoaderCircle, Send, Trash2, X } from 'lucide-react'
import { localeTag, t } from './i18n'

// KI-Einstellung (Dialog) und KI-Chat (Dokumentenreiter). Beide arbeiten über die vom App-Shell gereichte api-Funktion.
export type ApiFn = (path: string, options?: RequestInit) => Promise<any>
export type ConfirmFn = (request: { title: string; message: string; confirmLabel: string }) => Promise<boolean>

type AiProvider = { key: string; label: string; short: string; models: string[]; checked: number; model: string; configured: boolean; active: boolean }
export type AiState = { active: string | null; providers: AiProvider[]; access: { files: boolean; database: boolean; write: boolean; delete: boolean } }
type RefreshReport = { updated: string[]; failed: Record<string, string>; skipped: string[] }
type AiMessage = { id: number; role: 'user' | 'assistant'; content: string; provider: string; model: string; created: number }

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))
const post = (api: ApiFn, path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) })

// ---------- KI-Einstellung ----------

export function AiSettingsDialog({ api, onClose }: { api: ApiFn; onClose: () => void }) {
  const [state, setState] = useState<AiState | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [costOpen, setCostOpen] = useState(false)
  const costRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api('/ai').then(setState).catch(err => setError(errorText(err)))
  }, [api])
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  // Das Kostenpopup schließt sich bei Klick außerhalb oder Escape, ohne den ganzen Dialog zu schließen.
  useEffect(() => {
    if (!costOpen) return
    const onDown = (event: MouseEvent) => {
      if (costRef.current?.contains(event.target as Node)) return
      event.stopPropagation()
      setCostOpen(false)
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      setCostOpen(false)
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [costOpen])

  // Jede Änderung wird sofort gespeichert; der Server liefert den neuen Stand zurück.
  const run = async (path: string, body: unknown, done: string) => {
    setError('')
    setMessage('')
    try {
      setState(await post(api, path, body))
      setMessage(done)
    } catch (err) {
      setError(errorText(err))
    }
  }

  // Lädt für alle Anbieter mit gespeichertem Schlüssel die aktuellen Modelle nach.
  const refreshModels = async () => {
    setRefreshing(true)
    setError('')
    setMessage('')
    try {
      const res = await post(api, '/ai/models/refresh', {}) as AiState & { report: RefreshReport }
      const { report } = res
      const name = (key: string) => res.providers.find(provider => provider.key === key)?.short ?? key
      setState(res)
      if (report.updated.length) setMessage(t('Modelle aktualisiert: {names}', { names: report.updated.map(name).join(', ') }))
      const failures = Object.entries(report.failed).map(([key, reason]) => `${name(key)}: ${reason}`)
      if (failures.length) setError(failures.join(' · '))
      if (!report.updated.length && !failures.length) setMessage(t('Kein Anbieter mit Schlüssel – zuerst einen Schlüssel speichern.'))
    } catch (err) {
      setError(errorText(err))
    } finally {
      setRefreshing(false)
    }
  }

  const setAccess = (key: 'files' | 'database' | 'write' | 'delete', value: boolean) => {
    const label = ({ files: t('Dateien'), database: t('Datenbank'), write: t('Schreiben'), delete: t('Löschen') })[key]
    void run('/ai/access', { [key]: value }, value ? t('Zugriff auf {name} eingeschaltet', { name: label }) : t('Zugriff auf {name} ausgeschaltet', { name: label }))
  }

  const scope = state ? [
    state.access.files && t('den Volltext von höchstens 6 Notizen, die zur Frage passen (je Notiz höchstens 6.000, insgesamt 40.000 Zeichen)'),
    state.access.database && t('die Liste der Notizen (Pfad, Titel, Status, Tags und Beschreibung, höchstens 300 Notizen)'),
  ].filter(Boolean).join('; ') : ''
  const accessText = !state ? '' : scope
    ? t('Zugriff auf Dokumente: Die aktive KI sieht bei jeder Frage {scope}. Diese Inhalte werden an den Anbieter des aktiven Modells gesendet.', { scope })
    : t('Zugriff auf Dokumente: Der Zugriff auf Notizen ist ausgeschaltet. Die KI sieht nur den Chat-Verlauf.')

  return <div className="options-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="options-page ai-settings-page" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title" tabIndex={-1} autoFocus>
      <div className="options-content">
        <header className="options-header">
          <button className="icon-button options-close" type="button" data-hint={t('Schließen')} aria-label={t('Schließen')} onClick={onClose}><X size={17}/></button>
          <h1 id="ai-settings-title">{t('KI-Einstellung')}</h1>
          <p>{t('Hinterlege Schlüssel und Modelle der KI-Assistenten. Aktiv ist immer nur eine KI; sie beantwortet den KI-Chat. Schlüssel werden auf dem Server gespeichert und nicht wieder angezeigt.')}</p>
        </header>
        <section className="options-group">
          <div className="ai-disclosure" ref={costRef}>
            <button type="button" className="ai-disclosure-row" aria-expanded={costOpen} aria-haspopup="dialog" onClick={() => setCostOpen(open => !open)}>
              <h3>{t('Kosten und Zugriff auf Dokumente')}</h3>
              <ChevronDown size={14}/>
            </button>
            {costOpen && <div className="ai-info-popup" role="dialog" aria-label={t('Kosten und Zugriff auf Dokumente')}>
              <p>{t('Kosten: Jede Frage im KI-Chat wird vom Anbieter nach verbrauchten Tokens abgerechnet. Dafür braucht der Schlüssel ein Konto mit Zahlungsmethode beim Anbieter. achates zeigt keine Kosten an; sie stehen im Konto des Anbieters.')}</p>
              {accessText && <p>{accessText}</p>}
            </div>}
          </div>
          {state && <section className="ai-access" aria-labelledby="ai-access-title">
            <h3 id="ai-access-title">{t('Zugriff der KI-Modelle')}</h3>
            <p className="small muted">{t('Gilt pauschal für alle KI-Modelle. Ausgeschaltet bekommt die KI den jeweiligen Teil der Notizen nicht zu sehen.')}</p>
            <div className="ai-access-switches">
              <label className="inline">
                <input type="checkbox" name="access-files" checked={state.access.files} onChange={event => setAccess('files', event.target.checked)}/>
                {t('Dateien (Volltext-Auszüge der Notizen)')}
              </label>
              <label className="inline">
                <input type="checkbox" name="access-database" checked={state.access.database} onChange={event => setAccess('database', event.target.checked)}/>
                {t('Datenbank (Verzeichnis: Pfad, Titel, Status, Tags, Beschreibung)')}
              </label>
              <label className="inline">
                <input type="checkbox" name="access-write" checked={state.access.write} onChange={event => setAccess('write', event.target.checked)}/>
                {t('Schreiben (Notizen anlegen, ändern und verschieben, wenn der Nutzer es verlangt)')}
              </label>
              <label className="inline">
                <input type="checkbox" name="access-delete" checked={state.access.delete} onChange={event => setAccess('delete', event.target.checked)}/>
                {t('Löschen (Notizen und Ordner in den Papierkorb verschieben)')}
              </label>
            </div>
            <div className="ai-toolbar">
              <button type="button" className="ai-btn ai-btn-primary" disabled={refreshing || !state} onClick={() => void refreshModels()}>
                {refreshing ? <LoaderCircle className="spin" size={14}/> : null} {t('Modelle aktualisieren')}
              </button>
            </div>
          </section>}
          {state
            ? <div className="ai-cards">{state.providers.map(provider => <AiProviderCard key={provider.key} provider={provider} run={run}/>)}</div>
            : <p className="small muted">{error ? '' : t('KI-Einstellungen werden geladen …')}</p>}
          {message && <p className="ai-note" role="status">{message}</p>}
          {error && <p className="ai-note is-error" role="alert">{error}</p>}
        </section>
      </div>
    </section>
  </div>
}

function AiProviderCard({ provider: p, run }: { provider: AiProvider; run: (path: string, body: unknown, done: string) => Promise<void> }) {
  const [key, setKey] = useState('')
  const [model, setModel] = useState(p.model)
  useEffect(() => setModel(p.model), [p.model])

  const saveKey = () => {
    const value = key.trim()
    if (!value) return
    setKey('')
    void run('/ai/provider', { provider: p.key, api_key: value }, t('{name}-Schlüssel gespeichert', { name: p.short }))
  }
  const saveModel = (name: string) => {
    const value = name.trim()
    if (!value) { setModel(p.model); return }
    if (value === p.model) return
    void run('/ai/provider', { provider: p.key, model: value }, t('{name}-Modell gespeichert', { name: p.short }))
  }

  return <article className={`ai-card${p.active ? ' is-active' : ''}`}>
    <div className="ai-card-head">
      <h3>{p.label}</h3>
      <label className="inline">
        <input type="checkbox" name="active" checked={p.active} onChange={event => {
          // Es gibt keinen „keine KI“-Zustand: aktiv wird man nur durch Wahl dieser KI.
          if (event.target.checked && !p.active) void run('/ai/active', { provider: p.key }, t('{name} ist jetzt aktiv', { name: p.short }))
        }}/>
        {t('Aktiv')}
      </label>
    </div>
    <p className="small muted">{p.configured ? t('Schlüssel gespeichert') : t('Kein Schlüssel hinterlegt')}</p>
    <p className="small muted">{p.checked
      ? t('Modelle abgerufen am {date}', { date: new Date(p.checked * 1000).toLocaleString(localeTag(), { dateStyle: 'short', timeStyle: 'short' }) })
      : t('Modelle: Vorgabe der App')}</p>
    <label className="ai-field">
      <span>{t('Schlüssel')}</span>
      <span className="ai-key-row">
        {/* Kein type=password: Passwortmanager würden das Feld sonst ausfüllen. Die Maskierung übernimmt die Klasse ai-secret. */}
        <input className="ai-secret" name="api_key" type="text" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          data-1p-ignore="" data-lpignore="true" data-bwignore="true"
          placeholder={p.configured ? t('Gespeichert – zum Ersetzen neu eingeben') : t('Schlüssel eingeben')}
          value={key} onChange={event => setKey(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); saveKey() } }}/>
        <button type="button" className="ai-btn ai-btn-primary" disabled={!key.trim()} onClick={saveKey}>{t('Speichern')}</button>
      </span>
    </label>
    <div className="ai-field">
      <span id={`ai-model-label-${p.key}`}>{t('Modell')}</span>
      <ModelCombobox id={`ai-model-${p.key}`} labelledBy={`ai-model-label-${p.key}`} value={model} options={p.models}
        onChange={setModel} onCommit={saveModel}/>
    </div>
    <div className="ai-card-actions">
      {p.configured && <button type="button" className="ai-btn ai-btn-danger" onClick={() => void run('/ai/provider', { provider: p.key, clear_key: true }, t('{name}-Schlüssel entfernt', { name: p.short }))}>{t('Schlüssel entfernen')}</button>}
    </div>
  </article>
}

// Eigene Combobox statt datalist/select: Die Liste erscheint im Dialog, nicht als Systemfenster.
function ModelCombobox({ id, labelledBy, value, options, onChange, onCommit }: {
  id: string; labelledBy: string; value: string; options: string[];
  onChange: (value: string) => void; onCommit: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = `${id}-list`
  const optionId = (index: number) => `${id}-option-${index}`

  const openList = () => {
    setOpen(true)
    setActive(Math.max(0, options.indexOf(value)))
  }
  const closeList = () => {
    setOpen(false)
    setActive(-1)
  }
  const choose = (name: string) => {
    closeList()
    onChange(name)
    onCommit(name)
  }

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' })
    // optionId hängt nur von id ab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active, id])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) { openList(); return }
      if (!options.length) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive(current => (current < 0 ? 0 : (current + step + options.length) % options.length))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (open && active >= 0 && options[active]) choose(options[active])
      else { closeList(); onCommit(value) }
    } else if (event.key === 'Escape' && open) {
      // Nur die Liste schließen, nicht den ganzen Dialog.
      event.preventDefault()
      event.stopPropagation()
      closeList()
    }
  }

  return <div className="ai-combobox">
    <input ref={inputRef} id={id} role="combobox" aria-labelledby={labelledBy} aria-expanded={open} aria-controls={listId}
      aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
      name="model" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={value}
      onChange={event => { onChange(event.target.value); setOpen(true); setActive(-1) }}
      onClick={() => { if (!open) openList() }}
      onBlur={() => { closeList(); onCommit(value) }}
      onKeyDown={onKeyDown}/>
    <button type="button" tabIndex={-1} className="ai-combobox-toggle" aria-label={t('Modelle anzeigen')}
      onMouseDown={event => event.preventDefault()}
      onClick={() => { if (open) closeList(); else { openList(); inputRef.current?.focus() } }}>
      <ChevronDown size={14}/>
    </button>
    {open && <ul id={listId} role="listbox" aria-labelledby={labelledBy} className="ai-combobox-list">
      {options.map((name, index) => <li key={name} id={optionId(index)} role="option" aria-selected={name === value}
        className={index === active ? 'is-active' : undefined}
        onMouseEnter={() => setActive(index)}
        onMouseDown={event => { event.preventDefault(); choose(name) }}>{name}</li>)}
    </ul>}
  </div>
}

// ---------- KI-Chat (Dokumentenreiter) ----------

// draft liegt in der App, damit ein nicht abgeschickter Text beim Reiterwechsel erhalten bleibt.
export function AiChatPanel({ api, confirm, revision, draft, onDraftChange, onOpenSettings }: { api: ApiFn; confirm: ConfirmFn; revision: number; draft: string; onDraftChange: (value: string) => void; onOpenSettings: () => void }) {
  const [messages, setMessages] = useState<AiMessage[]>([])
  const [loaded, setLoaded] = useState(false)
  const [ai, setAi] = useState<AiState | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Verlauf und KI-Stand laden; revision ändert sich, wenn der Einstellungsdialog geschlossen wurde.
  useEffect(() => {
    let alive = true
    Promise.all([api('/ai/chat'), api('/ai')])
      .then(([chat, state]) => {
        if (!alive) return
        setMessages(chat.messages)
        setAi(state)
        setLoaded(true)
      })
      .catch(err => { if (alive) setError(errorText(err)) })
    return () => { alive = false }
  }, [api, revision])

  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTop = log.scrollHeight
  }, [messages, pending])

  const send = async () => {
    const text = draft.trim()
    if (!text || pending) return
    setPending(true)
    setError('')
    onDraftChange('')
    try {
      const res = await post(api, '/ai/chat', { message: text })
      setMessages(res.messages)
    } catch (err) {
      onDraftChange(text) // Entwurf zurückgeben, damit nichts verloren geht
      setError(errorText(err))
    } finally {
      setPending(false)
      inputRef.current?.focus()
    }
  }

  const clear = async () => {
    const ok = await confirm({
      title: t('KI-Chat-Verlauf löschen?'),
      message: t('Alle Nachrichten dieses KI-Chats werden gelöscht.\n\nDas lässt sich nicht rückgängig machen.'),
      confirmLabel: t('Löschen'),
    })
    if (!ok) return
    try {
      setMessages((await post(api, '/ai/chat/clear', {})).messages)
      setError('')
    } catch (err) {
      setError(errorText(err))
    }
  }

  const activeProvider = ai?.providers.find(p => p.key === ai.active)
  const ready = Boolean(activeProvider?.configured)

  return <section className="ai-chat" aria-label={t('KI-Chat')}>
    <div className="ai-chat-head">
      <span className="small muted">{activeProvider ? t('Aktive KI: {name}', { name: activeProvider.label }) : t('Keine KI aktiv')}</span>
      <span className="spacer"/>
      <button type="button" className="ai-chat-clear" disabled={pending || !messages.length} onClick={() => void clear()}><Trash2 size={14}/> {t('Verlauf löschen')}</button>
    </div>
    {loaded && !ready && <div className="ai-chat-notice">
      <span>{t('Für den Chat ist keine KI mit Schlüssel aktiv.')}</span>
      <button type="button" className="ai-btn ai-btn-primary" onClick={onOpenSettings}>{t('KI-Einstellung öffnen')}</button>
    </div>}
    <div ref={logRef} className="ai-chat-log" role="log" aria-live="polite">
      {loaded && !messages.length && <p className="muted ai-chat-empty">{t('Noch keine Nachrichten. Frag zum Beispiel: „Welche Notizen sind noch im Entwurf?“ oder „Fasse die Notiz zum Projekt zusammen.“')}</p>}
      {messages.map(message => <div key={message.id} className={`ai-msg ${message.role}`}>
        <div className="ai-msg-text">{message.content}</div>
        {message.role === 'assistant' && message.model && <div className="ai-msg-meta small muted">{message.model}</div>}
      </div>)}
      {pending && <div className="ai-msg assistant pending"><LoaderCircle className="spin" size={14}/> {t('Antwort wird erstellt …')}</div>}
    </div>
    {error && <p className="ai-chat-error" role="alert">{error}</p>}
    <div className="ai-chat-compose">
      <textarea ref={inputRef} rows={2} value={draft} disabled={pending}
        placeholder={t('Frage an die KI … (Enter sendet, Umschalt+Enter macht eine neue Zeile)')}
        onChange={event => onDraftChange(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() } }}/>
      <button type="button" className="ai-btn ai-btn-primary" disabled={pending || !draft.trim()} onClick={() => void send()}><Send size={15}/> {t('Senden')}</button>
    </div>
  </section>
}
