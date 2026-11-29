// Symbolauswahl wie im Datei-Dialog: Popup mit Suche, Kategorien und Rasterauswahl aus der Symbolbibliothek.
import {useEffect, useMemo, useState} from 'react'
import {createPortal} from 'react-dom'
import {Search} from 'lucide-react'
import {DynamicIcon} from 'lucide-react/dynamic'
import {t} from './i18n'
import {fileIconCategories, fileIconLabel, getFileIconCategories, symbolNames, type FileIconCategory} from './symbolLibrary'

export function SymbolPicker({left,top,selected,onPick,onClose}:{left:number;top:number;selected:string;onPick:(name:string)=>void;onClose:()=>void}){
  const [query,setQuery]=useState(''),[category,setCategory]=useState<FileIconCategory>('all')
  useEffect(()=>{const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose()};document.addEventListener('keydown',onKey);return()=>document.removeEventListener('keydown',onKey)},[onClose])
  const visible=useMemo(()=>{
    const needle=query.trim().toLocaleLowerCase()
    return symbolNames.filter(key=>(category==='all'||getFileIconCategories(key).includes(category))&&(!needle||key.toLocaleLowerCase().includes(needle)||fileIconLabel(key).toLocaleLowerCase().includes(needle)))
  },[query,category])
  return createPortal(<div className="file-icon-picker over-modal" role="dialog" aria-label={t('Symbol auswählen')} style={{left,top}}>
    <label className="file-icon-search"><Search size={14}/><input autoFocus value={query} onChange={event=>{setQuery(event.target.value);setCategory('all')}} placeholder={t('Nach Icon oder Begriff suchen …')}/></label>
    <div className="file-icon-category-control"><div className="file-icon-categories" role="tablist" aria-label={t('Symbolkategorien')}>{fileIconCategories.map(item=><button type="button" role="tab" aria-selected={category===item.id} className={category===item.id?'active':''} key={item.id} onClick={()=>setCategory(item.id)}>{t(item.label)}</button>)}</div></div>
    <div className="file-icon-grid">{visible.map(key=><button type="button" key={key} className={`file-icon-choice${selected===key?' selected':''}`} data-hint={fileIconLabel(key)} aria-label={fileIconLabel(key)} onClick={()=>onPick(key)}><DynamicIcon name={key as never} size={17}/></button>)}{visible.length===0&&<span className="file-icon-empty">{t('Keine passenden Symbole gefunden')}</span>}</div>
  </div>,document.body)
}
