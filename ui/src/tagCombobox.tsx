import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { t } from './i18n'

// Tag-Eingabe mit Vorschlägen aus dem Archiv. Die Eingabe ist eine kommagetrennte Liste; vorgeschlagen wird das Tag hinter dem letzten Komma.
// Bereits eingetragene Tags erscheinen nicht noch einmal. Die Liste schließt mit Escape, nur die Liste, nicht der Dialog.
const MAX_SUGGESTIONS = 50

// Teilt die Eingabe in den festen Anfang (bis einschließlich dem letzten Komma) und das Tag, das gerade getippt wird.
export function splitTagInput(value: string): { head: string; fragment: string } {
  const comma = value.lastIndexOf(',')
  return comma < 0 ? { head: '', fragment: value.trimStart() } : { head: value.slice(0, comma + 1), fragment: value.slice(comma + 1).trimStart() }
}

// Vorschläge: Tags, die noch nicht in der Liste stehen und zum getippten Teil passen. Treffer am Anfang kommen zuerst.
export function tagSuggestions(options: string[], value: string): string[] {
  const { head, fragment } = splitTagInput(value)
  const entered = new Set(head.split(',').map(tag => tag.trim().toLocaleLowerCase()).filter(Boolean))
  const needle = fragment.trim().toLocaleLowerCase()
  const matches = options.filter(option => {
    const lower = option.toLocaleLowerCase()
    return !entered.has(lower) && (!needle || lower.includes(needle))
  })
  matches.sort((left, right) => Number(!left.toLocaleLowerCase().startsWith(needle)) - Number(!right.toLocaleLowerCase().startsWith(needle)))
  return matches.slice(0, MAX_SUGGESTIONS)
}

// Setzt das gewählte Tag an die Stelle des getippten Teils und hängt ein Komma an, damit das nächste Tag direkt folgen kann.
export function chooseTag(value: string, tag: string): string {
  const { head } = splitTagInput(value)
  return `${head ? `${head.replace(/\s*$/, '')} ` : ''}${tag}, `
}

export function TagCombobox({ id, labelledBy, value, options, disabled, onChange }: {
  id: string; labelledBy: string; value: string; options: string[]; disabled?: boolean; onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = `${id}-list`
  const optionId = (index: number) => `${id}-option-${index}`
  const suggestions = useMemo(() => tagSuggestions(options, value), [options, value])
  const showList = open && !disabled && suggestions.length > 0

  const openList = () => {
    setOpen(true)
    setActive(-1)
  }
  const closeList = () => {
    setOpen(false)
    setActive(-1)
  }
  const choose = (tag: string) => {
    closeList()
    onChange(chooseTag(value, tag))
    inputRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!showList) { openList(); return }
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive(current => (current < 0 ? (step > 0 ? 0 : suggestions.length - 1) : (current + step + suggestions.length) % suggestions.length))
    } else if (event.key === 'Enter') {
      // Nur ein markierter Vorschlag wird übernommen; sonst bleibt Enter wie gewohnt (Speichern).
      if (showList && active >= 0 && suggestions[active]) {
        event.preventDefault()
        choose(suggestions[active])
      }
    } else if (event.key === 'Escape' && showList) {
      event.preventDefault()
      event.stopPropagation()
      closeList()
    }
  }

  return <div className="ai-combobox tag-combobox">
    <input ref={inputRef} id={id} role="combobox" aria-labelledby={labelledBy} aria-expanded={showList} aria-controls={listId}
      aria-autocomplete="list" aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
      name="tags" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} disabled={disabled}
      value={value}
      onChange={event => { onChange(event.target.value); openList() }}
      onFocus={openList}
      onBlur={closeList}
      onKeyDown={onKeyDown}/>
    <button type="button" tabIndex={-1} className="ai-combobox-toggle" aria-label={t('Tag-Vorschläge anzeigen')} disabled={disabled || suggestions.length === 0}
      onMouseDown={event => event.preventDefault()}
      onClick={() => { if (showList) closeList(); else { openList(); inputRef.current?.focus() } }}>
      <ChevronDown size={14}/>
    </button>
    {showList && <ul id={listId} role="listbox" aria-labelledby={labelledBy} className="ai-combobox-list">
      {suggestions.map((tag, index) => <li key={tag} id={optionId(index)} role="option" aria-selected={false}
        className={index === active ? 'is-active' : undefined}
        onMouseEnter={() => setActive(index)}
        onMouseDown={event => { event.preventDefault(); choose(tag) }}>{tag}</li>)}
    </ul>}
  </div>
}
