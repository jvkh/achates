import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react'
import {ChevronDown, ChevronRight, LayoutGrid, List} from 'lucide-react'
import 'katex/dist/katex.min.css'
import {t} from './i18n'
import {itemLabel, type IndexRow, type ReaderTreeItem} from './readerIndex'
import {notePreviewHtml, type ExportView} from './htmlExport'
import type {ExtendedMarkdownOptions, RuleStyle} from './MarkdownCanvasEditor'

// Darstellungsschalter und Regeln wie beim Export, damit die Vorschau der Leseansicht entspricht.
export type ReaderPreviewOptions={extended:ExtendedMarkdownOptions;ruleStyles:{equals:RuleStyle;hyphens:RuleStyle;asterisks:RuleStyle};view:ExportView}

export type ReaderLandingView='tiles'|'list'

type ReaderLandingProps={
  heading:string
  pages:ReaderTreeItem[]
  emptyText:string
  hint?:string
  view:ReaderLandingView
  onViewChange:(view:ReaderLandingView)=>void
  renderIcon:(path:string)=>ReactNode
  onOpen:(path:string)=>void
  // Suchkarte im Stil des Suchdialogs (wird von der App gerendert), nur auf der Startseite gesetzt.
  search?:ReactNode
  previewOptions:ReaderPreviewOptions
  // Archivtitel: öffnet den Infodialog, wenn das Archiv eine Info-Datei hat.
  onTitleClick?:()=>void
}

// Abstand, ab dem eine Kachelvorschau schon vor dem Sichtbarwerden gerendert wird, damit sie beim Scrollen fertig ist.
const PREVIEW_RENDER_MARGIN='600px 0px'

// Gerenderter Anfang einer Notiz als Kachelvorschau. Der Inhalt ist inert, weil die Kachel selbst ein Knopf ist.
// Gerendert wird erst, wenn die Kachel in der Nähe des sichtbaren Bereichs ist (auch innerhalb eines scrollenden Containers); danach bleibt sie gerendert.
export function NotePreview({notePath,markdown,options,className='reader-tile-preview'}:{notePath:string;markdown:string;options:ReaderPreviewOptions;className?:string}){
  const ref=useRef<HTMLSpanElement>(null)
  const [near,setNear]=useState(()=>typeof IntersectionObserver==='undefined')
  useEffect(()=>{
    if(near||!ref.current)return
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setNear(true);observer.disconnect()}},{rootMargin:PREVIEW_RENDER_MARGIN})
    observer.observe(ref.current)
    return()=>observer.disconnect()
  },[near])
  const optionKey=JSON.stringify(options)
  const html=useMemo(()=>near?notePreviewHtml({notePath,markdown,...options}):'',[near,notePath,markdown,optionKey])
  if(!near)return <span ref={ref} className={className} aria-hidden="true" {...{inert:''}}/>
  if(!html.trim())return null
  return <span className={className} aria-hidden="true" {...{inert:''}} dangerouslySetInnerHTML={{__html:html}}/>
}

// Umschalter Kacheln/Liste, gemeinsam für Startseite und Suchergebnisse.
export function ViewToggle({view,onViewChange,label}:{view:ReaderLandingView;onViewChange:(view:ReaderLandingView)=>void;label:string}){
  const viewOptions:Array<{value:ReaderLandingView;label:string;icon:ReactNode}>=[
    {value:'tiles',label:t('Als Kacheln anzeigen'),icon:<LayoutGrid size={16}/>},
    {value:'list',label:t('Als Liste anzeigen'),icon:<List size={16}/>},
  ]
  return <div className="view-toggle" role="group" aria-label={label}>
    {viewOptions.map(option=><button key={option.value} type="button" aria-pressed={view===option.value} aria-label={option.label} data-hint={option.label} className={view===option.value?'is-active':undefined} onClick={()=>onViewChange(option.value)}>{option.icon}</button>)}
  </div>
}

// Startseite bzw. Archiv im Lesemodus: optional Suchkarte, darunter die Startseiten als Kacheln oder Liste.
export function ReaderLanding({heading,pages,emptyText,hint,view,onViewChange,renderIcon,onOpen,search,previewOptions,onTitleClick}:ReaderLandingProps){
  return <section className="reader-landing">
    <header className="reader-landing-header">
      <div><h1>{onTitleClick?<button type="button" className="reader-landing-title" onClick={onTitleClick}>{heading}</button>:heading}</h1>{hint&&!pages.length&&<p>{hint}</p>}</div>
      {pages.length>0&&<ViewToggle view={view} onViewChange={onViewChange} label={t('Ansicht wählen')}/>}
    </header>
    {search}
    {pages.length>0?<ul className={`reader-entries reader-entries-${view}`}>{pages.map(page=>{
      return <li key={page.path}><button type="button" className={view==='tiles'?'reader-tile':'reader-list-item'} onClick={()=>onOpen(page.path)}>
        <span className="reader-entry-title">{renderIcon(page.path)}<strong>{itemLabel(page)}</strong></span>
        {page.description&&<small className="reader-entry-description">{page.description}</small>}
        {view==='tiles'&&<NotePreview notePath={page.path} markdown={page.head||''} options={previewOptions}/>}
        {page.tags?.length?<small className="reader-entry-meta">{page.tags.join(' · ')}</small>:null}
      </button></li>
    })}</ul>:<div className="reader-landing-empty">{emptyText}</div>}
  </section>
}

type ReaderIndexRowsProps={
  rows:IndexRow[]
  rowHeight:number
  renderIcon:(kind:'folder'|'note',path:string)=>ReactNode
  onToggle:(path:string)=>void
  onOpen:(path:string)=>void
}

// Zeilen des Inhaltsverzeichnisses. Jede Zeile hat genau die Höhe einer Canvas-Zeile, damit sie unter dem Callout aufgeht.
export function ReaderIndexRows({rows,rowHeight,renderIcon,onToggle,onOpen}:ReaderIndexRowsProps){
  return <ul className="reader-index-list">{rows.map((row,index)=>{
    if(row.kind==='empty')return <li key={`empty-${index}`} className="reader-index-row reader-index-empty" style={{height:rowHeight,lineHeight:`${rowHeight}px`}}>{row.label}</li>
    const indent={paddingLeft:6+row.depth*18,height:rowHeight,lineHeight:`${rowHeight}px`}
    if(row.kind==='folder')return <li key={row.path} className="reader-index-row" style={indent}>
      <button type="button" className="reader-index-toggle" aria-expanded={row.open} onClick={()=>onToggle(row.path)}>
        {row.open?<ChevronDown size={14}/>:<ChevronRight size={14}/>}{renderIcon('folder',row.path)}<span>{row.label}</span>
      </button>
    </li>
    return <li key={row.path} className="reader-index-row" style={indent}>
      <button type="button" className="reader-index-link" onClick={()=>onOpen(row.path)}>{renderIcon('note',row.path)}<span>{row.label}</span></button>
    </li>
  })}</ul>
}
