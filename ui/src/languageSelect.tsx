import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { LanguageFlag } from './flags'
import { languages, t, useLanguage, type Language } from './i18n'

// Language picker in the appearance settings (flag + name).
export function LanguageSelect({ onChange }: { onChange: (language: Language) => void }) {
  const language = useLanguage()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [popup, setPopup] = useState<CSSProperties | null>(null)
  const [active, setActive] = useState(0)
  const listId = 'language-list-setting'
  const selected = languages.find(option => option.code === language)

  const close = (restoreFocus = false) => {
    setPopup(null)
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus())
  }
  const open = () => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    const index = Math.max(0, languages.findIndex(option => option.code === language))
    const style: CSSProperties = { left: Math.max(8, Math.min(window.innerWidth - rect.width - 8, rect.left)), top: rect.bottom + 5, width: Math.max(rect.width, 150) }
    setActive(index)
    setPopup(style)
    requestAnimationFrame(() => popupRef.current?.querySelector<HTMLButtonElement>(`[data-choice-index="${index}"]`)?.focus())
  }

  useEffect(() => {
    if (!popup) return
    const pointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node) && !popupRef.current?.contains(event.target as Node)) close()
    }
    const reposition = () => close()
    document.addEventListener('pointerdown', pointer, true)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [popup])

  const moveActive = (next: number) => {
    const index = (next + languages.length) % languages.length
    setActive(index)
    requestAnimationFrame(() => popupRef.current?.querySelector<HTMLButtonElement>(`[data-choice-index="${index}"]`)?.focus())
  }
  const choose = (index: number) => {
    onChange(languages[index].code)
    close(true)
  }

  const label = t('Sprache')
  const trigger = <button ref={triggerRef} type="button" className="settings-select-trigger" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={Boolean(popup)} aria-controls={listId} onClick={() => popup ? close() : open()} onKeyDown={triggerKeyDown}>
        <span className="settings-select-value"><LanguageFlag code={language}/><span>{selected?.name}</span></span>
        <ChevronDown size={14}/>
      </button>

  function triggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      if (!popup) open()
      else moveActive(active + (event.key === 'ArrowUp' ? -1 : 1))
    } else if (event.key === 'Escape' && popup) {
      event.preventDefault()
      close(true)
    }
  }

  return <div className="language-select language-select-setting" ref={rootRef}>
    {trigger}
    {popup && createPortal(<div ref={popupRef} id={listId} className="settings-select-popup language-select-popup" role="listbox" aria-label={label} style={popup} onKeyDown={event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); moveActive(active + (event.key === 'ArrowUp' ? -1 : 1)) }
      else if (event.key === 'Home') { event.preventDefault(); moveActive(0) }
      else if (event.key === 'End') { event.preventDefault(); moveActive(languages.length - 1) }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(active) }
      else if (event.key === 'Escape') { event.preventDefault(); close(true) }
    }}>
      {languages.map((option, index) => <button key={option.code} type="button" role="option" aria-selected={option.code === language} data-choice-index={index} className={`settings-select-option${option.code === language ? ' selected' : ''}`} onMouseEnter={() => setActive(index)} onClick={() => choose(index)}>
        <span className="settings-select-value"><LanguageFlag code={option.code}/><span>{option.name}</span></span>
      </button>)}
    </div>, document.body)}
  </div>
}
