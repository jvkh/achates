import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'

// Auswahlfeld mit eigener Darstellung statt des nativen select: Auslöser zeigt die Auswahl, darunter öffnet sich eine Liste.
// Tastatur: Pfeiltasten wählen, Enter übernimmt, Escape schließt nur die Liste. Ein Klick außerhalb schließt sie ebenfalls.
export type ValueOption = { value: string; label: string; hint?: string }

export function ValueCombobox({ id, labelledBy, value, options, disabled, onChange }: {
  id: string; labelledBy: string; value: string; options: ValueOption[]; disabled?: boolean; onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listId = `${id}-list`
  const optionId = (index: number) => `${id}-option-${index}`
  const selected = options.find(option => option.value === value)
  const showList = open && !disabled

  const openList = () => {
    setActive(Math.max(0, options.findIndex(option => option.value === value)))
    setOpen(true)
  }
  const closeList = () => {
    setOpen(false)
    setActive(-1)
  }
  const choose = (option: ValueOption) => {
    closeList()
    if (option.value !== value) onChange(option.value)
    buttonRef.current?.focus()
  }

  // Klick außerhalb schließt die Liste.
  useEffect(() => {
    if (!showList) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) closeList()
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [showList])

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!showList) { openList(); return }
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive(current => (current + step + options.length) % options.length)
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (!showList) return
      event.preventDefault()
      if (options[active]) choose(options[active])
    } else if (event.key === 'Escape' && showList) {
      event.preventDefault()
      event.stopPropagation()
      closeList()
    }
  }

  return <div ref={rootRef} className="value-combobox">
    <button ref={buttonRef} id={id} type="button" role="combobox" aria-labelledby={labelledBy} aria-haspopup="listbox" aria-expanded={showList}
      aria-controls={showList ? listId : undefined} aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
      className="value-combobox-trigger" disabled={disabled} onKeyDown={onKeyDown}
      onClick={() => { if (showList) closeList(); else openList() }}>
      <span className="value-combobox-value">{selected?.label ?? ''}</span>
      <ChevronDown size={15} aria-hidden="true"/>
    </button>
    {showList && <ul id={listId} role="listbox" aria-labelledby={labelledBy} className="value-combobox-list">
      {options.map((option, index) => <li key={option.value} id={optionId(index)} role="option" aria-selected={option.value === value}
        className={`${index === active ? 'is-active' : ''}${option.value === value ? ' is-selected' : ''}`.trim() || undefined}
        onMouseEnter={() => setActive(index)}
        onMouseDown={event => { event.preventDefault(); choose(option) }}>
        <span>{option.label}</span>{option.hint&&<small>{option.hint}</small>}
      </li>)}
    </ul>}
  </div>
}
