// Dialog "Eigene Darstellung" für Callouts: Basis-Callout, Titel, Symbol, Farben, Zustand und Schatten. Gibt die Werte zurück; geschrieben wird im Editor.
import {useEffect, useRef, useState, type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {DynamicIcon} from 'lucide-react/dynamic'
import {ChevronDown, Shapes, X} from 'lucide-react'
import {t} from './i18n'
import {isCalloutIconName} from './calloutIcon'
import {ColorTagRow, colorTagBackgrounds, colorTagForegrounds} from './colorTagControls'
import {SymbolPicker} from './symbolPicker'
import {moveMenuFocus} from './menuKeyboard'
import type {CalloutDesign} from './calloutDesign'

type DesignChoice={value:string;label:string;icon?:ReactNode;callout?:string}

// Symbol-Anzeige: Symbol aus der Bibliothek oder das eingegebene Zeichen.
function symbolPreview(icon:string){
  if(!icon)return null
  return isCalloutIconName(icon)?<DynamicIcon name={icon as never} size={22}/>:<span className="callout-design-glyph">{icon}</span>
}

// Symbolspalte in Callout-Menüs: Ohne Symbol (z. B. kachel) bleibt ein unsichtbarer Platzhalter, damit der Text in einer Spalte beginnt.
export function CalloutPopupIcon({icon}:{icon?:ReactNode}){
  const empty=icon===undefined||icon===null||icon===''
  return <span className={`callout-popup-icon${empty?' is-dummy':''}`} aria-hidden="true">{empty?'●':icon}</span>
}

// Eigene Auswahlbox im Stil des Callout-Menüs der Werkzeugleiste: Auslöser mit aktueller Wahl, Popup mit Symbolen und Farbpunkten.
function DesignSelect({label,value,choices,onChange}:{label:string;value:string;choices:readonly DesignChoice[];onChange:(value:string)=>void}){
  const [popup,setPopup]=useState<{left:number;top:number;width:number}|null>(null)
  const triggerRef=useRef<HTMLButtonElement>(null),popupRef=useRef<HTMLDivElement>(null)
  const isOpen=popup!==null
  const selected=choices.find(choice=>choice.value===value)??choices[0]
  // Symbolspalte nur, wenn mindestens ein Eintrag ein Symbol-Feld hat (die Markierungs-Auswahl hat keins).
  const withIcons=choices.some(choice=>choice.icon!==undefined)
  const close=(restoreFocus=false)=>{setPopup(null);if(restoreFocus)triggerRef.current?.focus()}
  const open=()=>{
    const rect=triggerRef.current?.getBoundingClientRect()
    if(!rect)return
    // Mindestbreite so, dass auch "Zusammenfassung" (längster Eintrag) mit Symbol und Farbpunkt ohne Abschneiden passt.
    const width=Math.max(rect.width,280),height=choices.length*34+12
    const below=rect.bottom+4+height<=window.innerHeight-8
    setPopup({left:Math.max(8,Math.min(rect.left,window.innerWidth-width-8)),top:below?rect.bottom+4:Math.max(8,rect.top-4-height),width})
  }
  // Beim Öffnen den gewählten Eintrag fokussieren.
  useEffect(()=>{if(isOpen)popupRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()},[isOpen])
  // Klick außerhalb von Auslöser und Popup schließt die Liste.
  useEffect(()=>{
    if(!isOpen)return
    const outside=(event:PointerEvent)=>{const target=event.target as Node;if(!triggerRef.current?.contains(target)&&!popupRef.current?.contains(target))setPopup(null)}
    document.addEventListener('pointerdown',outside,true)
    return()=>document.removeEventListener('pointerdown',outside,true)
  },[isOpen])
  return <div className="callout-design-select">
    <button ref={triggerRef} type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={isOpen} className="callout-design-select-trigger" onClick={()=>isOpen?close():open()} onKeyDown={event=>{if(!isOpen&&(event.key==='ArrowDown'||event.key==='ArrowUp')){event.preventDefault();open()}}}>
      {withIcons&&<CalloutPopupIcon icon={selected?.icon}/>}
      <span className="callout-design-select-value">{selected?.label}</span>
      <ChevronDown size={15} aria-hidden="true"/>
    </button>
    {popup&&createPortal(<div ref={popupRef} className="tree-context-menu callout-popup callout-design-select-popup" role="listbox" aria-label={label} style={{left:popup.left,top:popup.top,width:popup.width}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);return}moveMenuFocus(event)}}>
      {choices.map(choice=><button key={choice.value} type="button" role="option" aria-selected={choice.value===value} data-callout={choice.callout} className={choice.value===value?'is-selected':''} onClick={()=>{onChange(choice.value);close(true)}}>{withIcons&&<CalloutPopupIcon icon={choice.icon}/>}<span>{choice.label}</span></button>)}
    </div>,document.body)}
  </div>
}

export function CalloutDesignDialog({mode,initial,onCancel,onApply}:{mode:'insert'|'edit';initial:CalloutDesign;onCancel:()=>void;onApply:(design:CalloutDesign)=>void}){
  const [design,setDesign]=useState<CalloutDesign>(initial)
  const [picker,setPicker]=useState<{left:number;top:number}|null>(null)
  const update=(patch:Partial<CalloutDesign>)=>setDesign(current=>({...current,...patch}))
  // Ein einzelnes Zeichen: ist das Symbol ein Name aus der Bibliothek, bleibt das Feld leer.
  const singleCharacter=isCalloutIconName(design.icon)?'':design.icon
  return createPortal(<div className="options-modal-backdrop metadata-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onCancel()}}>
    <form className="metadata-dialog callout-design-dialog" role="dialog" aria-modal="true" aria-labelledby="callout-design-title" onSubmit={event=>{event.preventDefault();onApply({...design,type:'tile',title:design.title.trim()})}}>
      <header className="metadata-dialog-header"><div><h2 id="callout-design-title">{mode==='insert'?t('Eigene Darstellung'):t('Eigene Darstellung ändern')}</h2></div><button className="icon-button" type="button" aria-label={t('Schließen')} onClick={onCancel}><X size={17}/></button></header>
      <label className="metadata-field">{t('Titel')}<input type="text" value={design.title} onChange={event=>update({title:event.target.value})}/></label>
      <div className="metadata-field metadata-icon-field"><span>{t('Symbol')}</span>
        <div className="metadata-icon-tile"><span className="metadata-icon-preview" aria-hidden="true">{symbolPreview(design.icon)}</span>
          <div className="callout-design-symbol-controls">
            <div className="callout-design-symbol-buttons">
              <button type="button" className="metadata-icon-button" aria-haspopup="dialog" onClick={event=>{const rect=event.currentTarget.getBoundingClientRect();setPicker({left:Math.max(8,Math.min(rect.left,window.innerWidth-336)),top:rect.bottom+6<window.innerHeight-300?rect.bottom+6:Math.max(8,rect.top-446)})}}><Shapes size={15}/>{t('Icon auswählen')}</button>
              <button type="button" className="metadata-icon-button" disabled={!design.icon} onClick={()=>update({icon:''})}>{t('Kein Symbol')}</button>
            </div>
            <label className="callout-design-character">{t('Oder ein Zeichen')}<input type="text" value={singleCharacter} placeholder="★" onChange={event=>update({icon:Array.from(event.target.value).slice(-1).join('')})}/></label>
          </div>
        </div>
      </div>
      <div className="metadata-field callout-design-colors">
        <ColorTagRow label={t('Hintergrundfarbe')} customLabel={t('Eigene Hintergrundfarbe definieren')} value={design.background} presets={colorTagBackgrounds} onChange={background=>update({background})}/>
        <ColorTagRow label={t('Titelfarbe')} customLabel={t('Eigene Titelfarbe definieren')} value={design.titleBackground} presets={colorTagBackgrounds} onChange={titleBackground=>update({titleBackground})}/>
        <ColorTagRow label={t('Titeltextfarbe')} customLabel={t('Eigene Titeltextfarbe definieren')} value={design.titleTextColor} presets={colorTagForegrounds} onChange={titleTextColor=>update({titleTextColor})}/>
        <ColorTagRow label={t('Textfarbe')} customLabel={t('Eigene Schriftfarbe definieren')} value={design.textColor} presets={colorTagForegrounds} onChange={textColor=>update({textColor})}/>
      </div>
      <div className="metadata-field callout-design-state"><span>{t('Anfangszustand')}</span>
        <DesignSelect label={t('Anfangszustand')} value={design.marker} choices={[{value:'',label:t('Nicht klappbar')},{value:'+',label:t('Aufgeklappt')},{value:'-',label:t('Eingeklappt')}]} onChange={marker=>update({marker:marker as CalloutDesign['marker']})}/>
      </div>
      <label className="callout-design-check"><input type="checkbox" checked={design.shadow} onChange={event=>update({shadow:event.target.checked})}/>{t('Schatten')}</label>
      <footer className="metadata-dialog-actions">
        <button type="button" onClick={onCancel}>{t('Abbrechen')}</button>
        <button type="submit" className="primary-button">{mode==='insert'?t('Einfügen'):t('Übernehmen')}</button>
      </footer>
      {picker&&<SymbolPicker left={picker.left} top={picker.top} selected={design.icon} onPick={name=>{update({icon:name});setPicker(null)}} onClose={()=>setPicker(null)}/>}
    </form>
  </div>,document.body)
}
