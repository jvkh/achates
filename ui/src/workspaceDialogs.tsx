import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ClipboardEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { FileText, Folder, ListTree, Link2, Pencil, Plus, RotateCcw, Search, Trash2, TriangleAlert, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { PrefixReport, PrefixToken } from './MarkdownCanvasEditor'
import { t, localeTag } from './i18n'
import { ANY_MARK_RUN_SOURCE } from './markdownMarkers'
import { TEMPLATES_DIR } from './readerIndex'

// Markierungen vor einer Fence-Zeile (z. B. "[!a:center] ```") gelten nicht für die Fence-Erkennung.
const LEADING_MARKS=new RegExp(`^\\s*(?:${ANY_MARK_RUN_SOURCE})+`)

export type TrashEntry={id:string;path:string;name:string;type:'note'|'folder';deleted:number}
export type OutlineHeading={level:number;text:string;offset:number}
export type SwitchNote={path:string;title:string;folder:string}
export type BacklinkResult={path:string;title:string}

// GitHub-artiger Anker-Slug einer Überschrift, z. B. „1. Überschriften“ → „1-überschriften“.
export function headingSlug(text:string){
  return text.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu,'').replace(/ /g,'-')
}

// Headings outside fenced code blocks, with the character offset of their line in the source.
export function extractOutline(markdown:string):OutlineHeading[]{
  const headings:OutlineHeading[]=[]
  let offset=0,fence:{char:string;length:number}|null=null
  for(const line of markdown.split('\n')){
    // Wie der Blockparser: Farb- und Ausrichtungsmarken vor dem Fence zählen nicht.
    const fenceMatch=line.replace(LEADING_MARKS,'').match(/^\s*(`{3,}|~{3,})(.*)$/)
    if(fence){
      // Ein Block schließt nur mit gleichem Zeichen, mindestens gleicher Länge und ohne Infotext.
      if(fenceMatch&&fenceMatch[1][0]===fence.char&&fenceMatch[1].length>=fence.length&&!fenceMatch[2].trim())fence=null
    }else if(fenceMatch){
      fence={char:fenceMatch[1][0],length:fenceMatch[1].length}
    }else{
      const heading=line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/)
      if(heading){
        const text=heading[2].replace(/\*\*|__|~~|`/g,'').replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').trim()
        if(text)headings.push({level:heading[1].length,text,offset})
      }
    }
    offset+=line.length+1
  }
  return headings
}

// Every word of the query must appear in the title or folder; titles that start with the query rank first.
function matchSwitchNotes(notes:SwitchNote[],query:string):SwitchNote[]{
  const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if(!words.length)return notes.slice(0,50)
  return notes
    .filter(note=>{const haystack=`${note.title} ${note.folder}`.toLocaleLowerCase();return words.every(word=>haystack.includes(word))})
    .sort((left,right)=>{
      const leftStart=left.title.toLocaleLowerCase().startsWith(words[0])?0:1
      const rightStart=right.title.toLocaleLowerCase().startsWith(words[0])?0:1
      return leftStart-rightStart||left.title.localeCompare(right.title,undefined,{sensitivity:'base'})
    })
    .slice(0,50)
}

// Funktion statt Konstante, damit t() erst beim Rendern übersetzt.
const shortcutGroups=():{title:string;items:{keys:string[];label:string}[]}[]=>[
  {title:t('Allgemein'),items:[
    {keys:[t('Strg/⌘'),'O'],label:t('Schnellwechsel: Notiz per Titel öffnen')},
    {keys:[t('Strg/⌘'),'K'],label:t('Diese Tastenkürzel anzeigen')},
    {keys:['Esc'],label:t('Dialog oder Menü schließen')},
  ]},
  {title:t('Dialoge'),items:[
    {keys:['Tab'],label:t('Zum nächsten Feld wechseln, am Ende wieder vorne beginnen')},
    {keys:[t('Umschalt'),'Tab'],label:t('Zum vorherigen Feld wechseln')},
    {keys:['↑','↓','←','→'],label:t('Zwischen Schaltflächen und Listeneinträgen wechseln')},
    {keys:['Esc'],label:t('Dialog schließen (nicht während eines laufenden Vorgangs)')},
  ]},
  {title:t('Editor'),items:[
    {keys:[t('Strg/⌘'),'F'],label:t('In der Notiz suchen')},
    {keys:[t('Strg'),'3'],label:t('Werkzeugleiste fokussieren (Pfeiltasten, Esc zurück zum Editor)')},
    {keys:[t('Strg'),'T'],label:t('In Vorlagen: Vorlagenbaustein am Cursor einfügen')},
    {keys:[t('Strg'),'I'],label:t('In Vorlagen: Symbolname am Cursor einfügen')},
    {keys:[t('Strg/⌘'),'H'],label:t('Suchen und ersetzen')},
  ]},
  {title:t('Lesemodus'),items:[
    {keys:['←'],label:t('Im Verlauf zurück')},
    {keys:['→'],label:t('Im Verlauf vor')},
  ]},
  {title:t('Dateiverzeichnis'),items:[
    {keys:['↑','↓'],label:t('Eintrag wechseln (wählt ihn aus)')},
    {keys:['←','→'],label:t('Ordner zuklappen/aufklappen bzw. zum übergeordneten Ordner')},
    {keys:[t('Pos1'),t('Ende')],label:t('Erster bzw. letzter sichtbarer Eintrag')},
    {keys:[t('Umschalt'),'↑/↓'],label:t('Auswahl bis zum Anker erweitern')},
    {keys:[t('Strg/⌘'),'↑/↓'],label:t('Fokus bewegen, Auswahl unverändert lassen')},
    {keys:[t('Leertaste')],label:t('Eintrag zur Auswahl hinzufügen bzw. entfernen')},
    {keys:['Enter'],label:t('Notiz öffnen bzw. Ordner auf-/zuklappen')},
    {keys:[t('Strg/⌘'),'A'],label:t('Alle Einträge auswählen')},
    {keys:[t('Strg/⌘'),'C/X/V'],label:t('Kopieren, ausschneiden, einfügen')},
    {keys:['F2'],label:t('Umbenennen')},
    {keys:[t('Entf')],label:t('Auswahl in den Papierkorb verschieben')},
    {keys:[t('Umschalt'),'F10'],label:t('Aktionsmenü öffnen')},
    {keys:[t('Buchstaben')],label:t('Eintrag anhand des Anfangs suchen')},
  ]},
]



function DialogShell({title,description,onClose,wide=false,className,headerActions,footer,onKeyDown,children}:{title:string;description?:string;onClose:()=>void;wide?:boolean;className?:string;headerActions?:ReactNode;footer?:ReactNode;onKeyDown?:(event:ReactKeyboardEvent<HTMLElement>)=>void;children:ReactNode}){
  const titleId=useId()
  return <div className="image-picker-backdrop workspace-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}>
    <section className={`image-picker workspace-dialog${wide?' workspace-dialog-wide':''}${className?` ${className}`:''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
      <header>
        <div><h2 id={titleId}>{title}</h2>{description&&<p>{description}</p>}</div>
        {headerActions}
        <button className="icon-button" type="button" aria-label={t('Schließen')} onClick={onClose}><X size={17}/></button>
      </header>
      {children}
      {footer&&<footer className="workspace-dialog-footer">{footer}</footer>}
    </section>
  </div>
}

function ListState({loading,error,empty,emptyText}:{loading:boolean;error:string;empty:boolean;emptyText:string}){
  if(loading)return <p className="workspace-dialog-state">{t('Wird geladen …')}</p>
  if(error)return <p className="workspace-dialog-state workspace-dialog-error" role="alert">{error}</p>
  if(empty)return <p className="workspace-dialog-state">{emptyText}</p>
  return null
}

const formatDeleted=(time:number)=>new Date(time*1000).toLocaleString(localeTag(),{dateStyle:'medium',timeStyle:'short'})

// Zweiter Anmeldeschritt, nur wenn das Konto 2FA hat und das Gerät nicht vertraut ist
export function TotpDialog({code,error,onCodeChange,onSubmit,onClose}:{code:string;error:string;onCodeChange:(value:string)=>void;onSubmit:(event:FormEvent<HTMLFormElement>)=>void;onClose:()=>void}){
  const inputs=useRef<(HTMLInputElement|null)[]>([])
  const formRef=useRef<HTMLFormElement|null>(null)
  // Nach einem Einfügen, das alle sechs Stellen füllt, wird einmal automatisch abgeschickt
  const submitAfterPaste=useRef(false)
  const focusSlot=(index:number)=>inputs.current[Math.min(Math.max(index,0),5)]?.focus()
  // Ziffern ab Position index einsetzen; Lücken gibt es nicht, der Code wächst nur bis zur letzten belegten Stelle
  const insertDigits=(index:number,digits:string)=>{
    const start=Math.min(index,code.length)
    const next=(code.slice(0,start)+digits+code.slice(start+digits.length)).slice(0,6)
    onCodeChange(next)
    focusSlot(start+digits.length)
    return next.length===6
  }
  useEffect(()=>{
    if(code.length===6&&submitAfterPaste.current){submitAfterPaste.current=false;formRef.current?.requestSubmit()}
  },[code])
  const handleChange=(index:number,value:string)=>{
    // Ein Zeichen über einer belegten Stelle ergibt zwei Ziffern; die alte fällt dann weg. Autofill liefert alle sechs auf einmal.
    const typed=value.replace(/\D/g,'').replace(code[index]??'','')
    if(!typed){onCodeChange(code.slice(0,index)+code.slice(index+1));return}
    insertDigits(index,typed)
  }
  const handleKeyDown=(index:number,event:ReactKeyboardEvent<HTMLInputElement>)=>{
    if(event.key==='Backspace'&&!event.currentTarget.value&&index>0){event.preventDefault();onCodeChange(code.slice(0,index-1)+code.slice(index));focusSlot(index-1)}
    if(event.key==='ArrowLeft'){event.preventDefault();focusSlot(index-1)}
    if(event.key==='ArrowRight'){event.preventDefault();focusSlot(index+1)}
    // Return bei vollständigem Code schickt ab; das Formular hat keinen Absende-Button
    if(event.key==='Enter'&&code.length===6){event.preventDefault();formRef.current?.requestSubmit()}
  }
  const handlePaste=(index:number,event:ClipboardEvent<HTMLInputElement>)=>{
    const digits=event.clipboardData.getData('text').replace(/\D/g,'')
    if(!digits)return
    event.preventDefault()
    if(insertDigits(index,digits))submitAfterPaste.current=true
  }
  return <DialogShell title={t('Zwei-Faktor-Code')} description={t('Gib den 6-stelligen Code deiner Authenticator-App ein.')} onClose={onClose} className="totp-dialog">
    <form className="totp-form" ref={formRef} onSubmit={onSubmit}>
      <label>{t('2FA-Code')}<div className="totp-digits">{Array.from({length:6},(_,index)=><input key={index} ref={element=>{inputs.current[index]=element}} inputMode="numeric" autoComplete={index===0?'one-time-code':'off'} aria-label={t('Ziffer {n}',{n:index+1})} value={code[index]??''} onChange={event=>handleChange(index,event.target.value)} onKeyDown={event=>handleKeyDown(index,event)} onPaste={event=>handlePaste(index,event)} onFocus={event=>event.target.select()} required autoFocus={index===0}/>)}</div></label>
      {error&&<div className="login-error">{error}</div>}
    </form>
  </DialogShell>
}

type TrashSort='deleted-desc'|'deleted-asc'|'name-asc'|'name-desc'
const trashNameCollator=new Intl.Collator(localeTag(),{numeric:true,sensitivity:'base'})
const trashDisplayName=(entry:TrashEntry)=>entry.name.replace(/\.md$/i,'')

// Nach Löschdatum oder Name sortieren; bei gleichem Löschdatum entscheidet der Name.
function sortTrashItems(items:TrashEntry[],sort:TrashSort){
  const byName=(left:TrashEntry,right:TrashEntry)=>trashNameCollator.compare(trashDisplayName(left),trashDisplayName(right))
  return [...items].sort((left,right)=>{
    if(sort.startsWith('name')) return sort==='name-asc'?byName(left,right):byName(right,left)
    const diff=sort==='deleted-asc'?left.deleted-right.deleted:right.deleted-left.deleted
    return diff||byName(left,right)
  })
}

export function TrashDialog({items,loading,busy,error,onRestore,onPurge,onEmpty,onClose}:{items:TrashEntry[];loading:boolean;busy:boolean;error:string;onRestore:(entry:TrashEntry)=>void;onPurge:(entry:TrashEntry)=>void;onEmpty:()=>void;onClose:()=>void}){
  const [sort,setSort]=useState<TrashSort>('deleted-desc')
  const sortedItems=useMemo(()=>sortTrashItems(items,sort),[items,sort])
  return <DialogShell title={t('Papierkorb')} description={t('Gelöschte Notizen und Ordner dieses Archivs sowie gelöschte Archive bleiben hier, bis du sie wiederherstellst oder endgültig löschst.')} onClose={()=>{if(!busy)onClose()}} footer={<button type="button" className="workspace-danger-button" disabled={busy||loading||!items.length} onClick={onEmpty}><Trash2 size={15}/><span>{t('Papierkorb leeren')}</span></button>}>
    <div className="workspace-list-wrap">
      <ListState loading={loading} error={error} empty={!loading&&!error&&!items.length} emptyText={t('Der Papierkorb ist leer.')}/>
      {!loading&&items.length>0&&<label className="workspace-sort-row"><span>{t('Sortieren nach')}</span><select value={sort} onChange={event=>setSort(event.target.value as TrashSort)}>
        <option value="deleted-desc">{t('Löschdatum, neueste zuerst')}</option>
        <option value="deleted-asc">{t('Löschdatum, älteste zuerst')}</option>
        <option value="name-asc">{t('Name, A–Z')}</option>
        <option value="name-desc">{t('Name, Z–A')}</option>
      </select></label>}
      {!loading&&items.length>0&&<ul className="workspace-list" aria-label={t('Gelöschte Einträge')}>
        {sortedItems.map(entry=>{const Icon:LucideIcon=entry.type==='folder'?Folder:FileText;const folder=entry.path.includes('/')?entry.path.slice(0,entry.path.lastIndexOf('/')):t('Hauptordner');return <li key={entry.id} className="workspace-list-row">
          <Icon size={16}/>
          <span className="workspace-list-text"><strong>{trashDisplayName(entry)}</strong><small>{t('{folder} · gelöscht {date}',{folder,date:formatDeleted(entry.deleted)})}</small></span>
          <button type="button" className="workspace-small-button" disabled={busy} onClick={()=>onRestore(entry)}><RotateCcw size={14}/><span>{t('Wiederherstellen')}</span></button>
          <button type="button" className="icon-button workspace-icon-danger" disabled={busy} aria-label={t('{name} endgültig löschen',{name:entry.name})} data-hint={t('Endgültig löschen')} onClick={()=>onPurge(entry)}><Trash2 size={15}/></button>
        </li>})}
      </ul>}
    </div>
  </DialogShell>
}

export function BacklinksDialog({title,results,loading,error,onOpen,onClose}:{title:string;results:BacklinkResult[];loading:boolean;error:string;onOpen:(path:string)=>void;onClose:()=>void}){
  return <DialogShell title={t('Backlinks')} description={t('Notizen, die auf „{title}“ verlinken.',{title})} onClose={onClose}>
    <div className="workspace-list-wrap">
      <ListState loading={loading} error={error} empty={!loading&&!error&&!results.length} emptyText={t('Keine andere Notiz verlinkt auf diese Notiz.')}/>
      {!loading&&results.length>0&&<ul className="workspace-list" aria-label={t('Verlinkende Notizen')}>
        {results.map(result=><li key={result.path}><button type="button" className="workspace-list-button" onClick={()=>onOpen(result.path)}><Link2 size={15}/><span className="workspace-list-text"><strong>{result.title}</strong><small>{result.path}</small></span></button></li>)}
      </ul>}
    </div>
  </DialogShell>
}

// Notizen, die ein Bild aus dem Bildarchiv einbinden; ein Klick auf einen Eintrag öffnet die Notiz.
export function ImageUsageDialog({name,results,loading,error,onOpen,onClose}:{name:string;results:{path:string}[];loading:boolean;error:string;onOpen:(path:string)=>void;onClose:()=>void}){
  return <DialogShell title={t('Verwendung')} description={t('Notizen, die „{name}“ verwenden.',{name})} onClose={onClose}>
    <div className="workspace-list-wrap">
      <ListState loading={loading} error={error} empty={!loading&&!error&&!results.length} emptyText={t('Keine Notiz verwendet dieses Medien-Objekt.')}/>
      {!loading&&!error&&results.length>0&&<ul className="workspace-list" aria-label={t('Notizen mit diesem Medien-Objekt')}>
        {results.map(result=><li key={result.path}><button type="button" className="workspace-list-button" onClick={()=>onOpen(result.path)}><FileText size={15}/><span className="workspace-list-text"><strong>{result.path.split('/').pop()}</strong><small>{result.path}</small></span></button></li>)}
      </ul>}
    </div>
  </DialogShell>
}

export function OutlineDialog({title,headings,onJump,onClose}:{title:string;headings:OutlineHeading[];onJump:(heading:OutlineHeading,index:number)=>void;onClose:()=>void}){
  return <DialogShell title={t('Gliederung')} description={t('Überschriften in „{title}“',{title})} onClose={onClose}>
    <div className="workspace-list-wrap">
      <ListState loading={false} error="" empty={!headings.length} emptyText={t('Diese Notiz hat noch keine Überschriften.')}/>
      {headings.length>0&&<ul className="workspace-list workspace-outline" aria-label={t('Überschriften')}>
        {headings.map((heading,index)=><li key={`${heading.offset}-${index}`}><button type="button" className="workspace-list-button" style={{paddingLeft:12+(heading.level-1)*16}} onClick={()=>onJump(heading,index)}><ListTree size={14}/><span className="workspace-list-text"><strong>{heading.text}</strong><small>{t('Ebene {level}',{level:heading.level})}</small></span></button></li>)}
      </ul>}
    </div>
  </DialogShell>
}

export function QuickSwitcherDialog({notes,onOpen,onClose}:{notes:SwitchNote[];onOpen:(path:string)=>void;onClose:()=>void}){
  const [query,setQuery]=useState('')
  const [active,setActive]=useState(0)
  const matches=useMemo(()=>matchSwitchNotes(notes,query),[notes,query])
  const listRef=useRef<HTMLUListElement>(null)
  useEffect(()=>{setActive(0)},[query])
  useEffect(()=>{listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({block:'nearest'})},[active])
  // Am Dialog statt am Eingabefeld: Hat gerade ein Trefferknopf den Fokus, wählen die Pfeile trotzdem den Eintrag.
  const onKeyDown=(event:ReactKeyboardEvent<HTMLElement>)=>{
    if(event.key==='ArrowDown'){event.preventDefault();setActive(current=>Math.min(current+1,matches.length-1))}
    else if(event.key==='ArrowUp'){event.preventDefault();setActive(current=>Math.max(current-1,0))}
    // Enter am Schließen-Knopf soll weiter schließen, nicht den markierten Treffer öffnen.
    else if(event.key==='Enter'&&!(event.target instanceof HTMLButtonElement&&!event.target.closest('#quick-switch-results'))){event.preventDefault();const note=matches[active];if(note)onOpen(note.path)}
  }
  return <DialogShell title={t('Schnellwechsel')} description={t('Notiz nach Titel oder Ordner suchen.')} onClose={onClose} onKeyDown={onKeyDown} wide>
    <div className="workspace-search">
      <Search size={16}/>
      <input autoFocus value={query} onChange={event=>setQuery(event.currentTarget.value)} placeholder={t('Titel eingeben …')} aria-label={t('Notiz suchen')} role="combobox" aria-expanded={matches.length>0} aria-controls="quick-switch-results" aria-activedescendant={matches[active]?`quick-switch-${active}`:undefined}/>
    </div>
    <div className="workspace-list-wrap">
      <ListState loading={false} error="" empty={!matches.length} emptyText={query.trim()?t('Keine passende Notiz gefunden.'):t('Dieses Archiv enthält noch keine Notizen.')}/>
      {matches.length>0&&<ul ref={listRef} id="quick-switch-results" className="workspace-list" role="listbox">
        {matches.map((note,index)=><li key={note.path} id={`quick-switch-${index}`} role="option" aria-selected={index===active}>
          <button type="button" className={`workspace-list-button${index===active?' is-active':''}`} tabIndex={-1} onPointerMove={()=>setActive(index)} onClick={()=>onOpen(note.path)}>
            <FileText size={15}/><span className="workspace-list-text"><strong>{note.title}</strong><small>{note.folder||t('Hauptordner')}</small></span>
          </button>
        </li>)}
      </ul>}
    </div>
  </DialogShell>
}

export function ShortcutsDialog({onClose}:{onClose:()=>void}){
  return <DialogShell title={t('Tastenkürzel')} onClose={onClose}>
    <div className="workspace-shortcuts">
      {shortcutGroups().map(group=><section key={group.title}>
        <h3>{group.title}</h3>
        <dl>{group.items.map(item=><div key={item.label}><dt>{item.keys.map((key,index)=><span key={key}>{index>0&&<span className="workspace-shortcut-plus">+</span>}<kbd>{key}</kbd></span>)}</dt><dd>{item.label}</dd></div>)}</dl>
      </section>)}
    </div>
  </DialogShell>
}

// Über-Dialog: Version, Versionsdatum und Erklärung des Namens. Das Bild steht rechts neben dem Text wie im Anmeldedialog.
export function AboutDialog({version,versionDate,onClose}:{version:string;versionDate:string;onClose:()=>void}){
  const formattedDate=new Date(`${versionDate}T00:00:00Z`).toLocaleDateString(localeTag(),{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'})
  return <DialogShell title={t('Über achates')} onClose={onClose} wide>
    <div className="about-scroll">
    <div className="about-body">
      <div className="about-text">
        <div className="about-brand"><span className="brand-mark"><img src="/favicon.png" alt="" width="30" height="30"/></span><span>achates</span></div>
        <dl className="about-meta">
          <dt>{t('Version')}</dt><dd>{version}</dd>
          <dt>{t('Versionsdatum')}</dt><dd>{formattedDate}</dd>
        </dl>
        <h3>{t('Woher der Name kommt')}</h3>
        <p>{t('Achates ist in der antiken Mythologie der treue Gefährte des Helden Aeneas. Im Epos „Aeneis“ von Vergil begleitet er ihn von der Flucht aus dem brennenden Troja bis zur Ankunft in Italien, durch Sturm, Irrfahrt und Gefahr.')}</p>
        <p>{t('Vergil nennt ihn „fidus Achates“, den treuen Achates. Die Wendung wurde sprichwörtlich für einen verlässlichen Begleiter, der nicht von der Seite weicht.')}</p>
        <p>{t('Der Name ist mit dem griechischen Wort für den Edelstein Achat verwandt. Als Name für eine Wissensanwendung steht er für einen beständigen Begleiter: treu, verlässlich und immer dabei, wenn Notizen, Gedanken und Wissen gebraucht werden.')}</p>
        <h3>{t('Entwicklung')}</h3>
        <p>{t('Konzeption und Entwicklung: Jörg von Kügelgen-Hempeler')}</p>
        <p className="about-note">{t('KI-gestützte Entwicklung mit Anthropic Claude und OpenAI Codex')}</p>
      </div>
      <img className="about-art" src="/achates.png" alt="" aria-hidden="true"/>
    </div>
    </div>
  </DialogShell>
}

// Funktion statt Konstante, damit t() erst beim Rendern übersetzt. Die Bausteine entsprechen render_note_template im Server.
// Einfügbare Bausteine; die Datumsformate stehen separat, weil sie nur innerhalb von {% now "…" %} gelten.
export const templateBlockGroups=():{title:string;items:{code:string;label:string}[]}[]=>[
  {title:t('Datum und Uhrzeit'),items:[
    {code:'{% now %}',label:t('Datum der Erstellung, z. B. 2026-11-02')},
    {code:'{% now "DD.MM.YYYY HH:mm" %}',label:t('Datum und Uhrzeit der Erstellung im eigenen Format')},
    {code:'{% filedate %}',label:t('Erstellungsdatum der neuen Notiz, Format wie bei {% now %}')},
  ]},
  {title:t('Inhalt der Vorlage'),items:[
    {code:'{% title %}',label:t('Titel der neuen Notiz; ohne set-title der Dateiname ohne .md')},
    {code:'{% tags %}',label:t('Schlagwörter der Vorlage, durch Komma getrennt')},
    {code:'{% status %}',label:t('Status der Vorlage, z. B. Entwurf')},
    {code:'{% summary %}',label:t('Beschreibung der Vorlage')},
  ]},
  {title:t('Festlegen beim Erstellen'),items:[
    {code:'{% set-filename "Name" %}',label:t('Dateiname der neuen Notiz; die Abfrage des Namens entfällt')},
    {code:'{% set-title "Titel" %}',label:t('Titel der neuen Notiz')},
    {code:'{% set-status "Entwurf" %}',label:t('Status der neuen Notiz: Entwurf, Überarbeitung, Freigegeben oder Veraltet')},
    {code:'{% set-cursor %}',label:t('Cursor an die Stelle dieses Bausteins setzen; mit „3, 1“ (Spalte, Zeile) an eine feste Stelle. Ohne Baustein steht der Cursor am Ende.')},
    {code:'{% set-icon "star" %}',label:t('Symbol der neuen Notiz, Name wie in der Symbolauswahl')},
    {code:'{% set-path-icons "star/house/smile" %}',label:t('Symbole von Notiz und den Ordnern aus set-filename, von der Notiz aufwärts durch / getrennt; leere Namen ändern nichts, mehr Namen als Ordner werden ignoriert')},
  ]},
]

const templateDateFormatGroup=():{title:string;items:{code:string;label:string}[]}=>({
  title:t('Datumsformate'),items:[
    {code:'YYYY · YY',label:t('Jahr vierstellig bzw. zweistellig')},
    {code:'MMMM · MMM · MM · M',label:t('Monat ausgeschrieben, abgekürzt, zweistellig bzw. ohne führende Null')},
    {code:'dddd · ddd · dd',label:t('Wochentag ausgeschrieben, abgekürzt bzw. zweibuchstabig')},
    {code:'DD · D',label:t('Tag zweistellig bzw. ohne führende Null')},
    {code:'HH · H · hh · h',label:t('Stunde im 24- bzw. 12-Stunden-Format')},
    {code:'mm · ss',label:t('Minute bzw. Sekunde, zweistellig')},
    {code:'A · a',label:t('AM/PM bzw. am/pm')},
    {code:'[Text]',label:t('Text in eckigen Klammern bleibt unverändert, z. B. [um] HH:mm')},
  ]
})

const templateBlockHints=():string[]=>[
  t('Die Bausteine werden nur beim Erstellen einer Notiz aus einer Vorlage ersetzt, nicht in der Vorlage selbst.'),
  t('In set-filename, set-title und set-status können {now}, {filedate}, {tags} und {summary} in geschweiften Klammern stehen, z. B. {now "YYYY-MM-DD"}. {title} ist dort nicht erlaubt.'),
  t('Eine Zeile, die nach dem Ersetzen nur noch aus Leerzeichen besteht, wird beim Erstellen der Notiz entfernt. Das gilt auch für Zeilen mit set-Bausteinen.'),
  t('Unbekannte Bausteine führen zu einer Fehlermeldung.'),
]

export function TemplateBlocksDialog({onClose}:{onClose:()=>void}){
  return <DialogShell title={t('Vorlagenbausteine')} description={t('Beim Erstellen einer Notiz aus einer Vorlage werden diese Bausteine durch Werte ersetzt.')} onClose={onClose} wide>
    <div className="workspace-shortcuts workspace-template-blocks">
      {[...templateBlockGroups(),templateDateFormatGroup()].map(group=><section key={group.title}>
        <h3>{group.title}</h3>
        <dl>{group.items.map(item=><div key={item.code}><dt><code>{item.code}</code></dt><dd>{item.label}</dd></div>)}</dl>
      </section>)}
      <section>
        <h3>{t('Hinweise')}</h3>
        <ul className="workspace-template-hints">{templateBlockHints().map(hint=><li key={hint}>{hint}</li>)}</ul>
      </section>
    </div>
  </DialogShell>
}

export function PrefixReportDialog({report,onClose}:{report:PrefixReport;onClose:()=>void}){
  return <div className="options-modal-backdrop file-search-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}>
    <section className="metadata-dialog" role="dialog" aria-modal="true" aria-labelledby="prefix-report-title">
      <header className="metadata-dialog-header"><div><h2 id="prefix-report-title">{t('Textmarkierungen ordnen')}</h2><p>{t('Ergebnis der Umsortierung')}</p></div><button className="icon-button" type="button" aria-label={t('Schließen')} onClick={onClose}><X size={17}/></button></header>
      <dl className="prefix-report">
        <div><dt>{t('Gefunden')}</dt><dd>{report.found}</dd></div>
        <div><dt>{t('Gültig')}</dt><dd>{report.valid}</dd></div>
        <div><dt>{t('Umsortiert')}</dt><dd>{report.reordered} {report.reordered===1?t('Zeile'):t('Zeilen')}</dd></div>
      </dl>
      <footer className="metadata-dialog-actions"><button type="button" className="primary" autoFocus onClick={onClose}>OK</button></footer>
    </section>
  </div>
}

// Prüft einen Archivnamen. Archive sind Ordner in der obersten Ebene; „Vorlagen“ ist der Systemordner.
export function archiveNameError(name:string,existing:string[],original=''):string{
  const value=name.trim()
  if(!value)return t('Bitte gib einen Namen ein.')
  if(/[\\/]/.test(value))return t('Der Name darf keine Schrägstriche enthalten.')
  if(value.startsWith('.'))return t('Der Name darf nicht mit einem Punkt beginnen.')
  if(value.toLocaleLowerCase()===TEMPLATES_DIR.toLocaleLowerCase())return t('„Vorlagen“ ist für den Systemordner reserviert.')
  if(value.toLocaleLowerCase()==='edit')return t('„edit“ ist für den Bearbeitungsmodus reserviert.')
  if(value.toLocaleLowerCase()==='help')return t('„help“ ist für die Anwendungshilfe reserviert.')
  const lower=value.toLocaleLowerCase()
  if(existing.some(item=>item!==original&&item.toLocaleLowerCase()===lower))return t('Ein Archiv mit diesem Namen gibt es bereits.')
  return ''
}

// Verwaltung der Archive: Liste mit Symbol, Anzeigetitel und Ordnername. Anlegen und Bearbeiten laufen immer über den Archiv-Einstellungen-Dialog (App); das Löschen bestätigt die App vorab.
export function ArchiveManagerDialog({archives,currentArchive,titles,busy,error,renderIcon,onCreate,onEdit,onDelete,onClose}:{archives:string[];currentArchive:string;titles:Record<string,string>;busy:boolean;error:string;renderIcon:(name:string,size:number)=>ReactNode;onCreate:()=>void;onEdit:(name:string)=>void;onDelete:(name:string)=>void;onClose:()=>void}){
  return <DialogShell title={t('Archive verwalten')} onClose={()=>{if(!busy)onClose()}} headerActions={<button type="button" className="workspace-small-button" disabled={busy} onClick={onCreate}><Plus size={14}/><span>{t('Neues Archiv')}</span></button>}>
    <div className="workspace-list-wrap archive-list-wrap">
      {error&&<p className="workspace-dialog-state workspace-dialog-error" role="alert">{error}</p>}
      <ul className="workspace-list archive-list" aria-label={t('Archiv')}>
        {archives.length===0&&<li className="workspace-dialog-state">{t('Noch kein Archiv vorhanden.')}</li>}
        {archives.map(name=><li key={name} className="workspace-list-row archive-row">
          <span className="archive-row-icon" aria-hidden="true">{renderIcon(name,16)}</span>
          <span className="workspace-list-text"><strong>{titles[name]?.trim()||name}</strong>{titles[name]?.trim()&&<small>{name}</small>}{name===currentArchive&&<small>{t('Aktuell geöffnet')}</small>}</span>
          <button type="button" className="icon-button" disabled={busy} aria-label={t('Metadaten von {name} bearbeiten',{name})} data-hint={t('Bearbeiten')} onClick={()=>onEdit(name)}><Pencil size={15}/></button>
          <button type="button" className="icon-button workspace-icon-danger" disabled={busy} aria-label={t('{name} löschen',{name})} data-hint={t('Löschen')} onClick={()=>onDelete(name)}><Trash2 size={15}/></button>
        </li>)}
      </ul>
    </div>
  </DialogShell>
}

export function InvalidPrefixesDialog({items,onJump,onClose}:{items:PrefixToken[];onJump:(item:PrefixToken)=>void;onClose:()=>void}){
  return <div className="options-modal-backdrop file-search-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}>
    <section className="file-search-dialog" role="dialog" aria-modal="true" aria-labelledby="invalid-prefixes-title">
      <header className="metadata-dialog-header"><div><h2 id="invalid-prefixes-title">{t('Ungültige Markierungen')}</h2><p>{items.length?(items.length===1?t('{count} Markierung gefunden',{count:items.length}):t('{count} Markierungen gefunden',{count:items.length})):t('Keine gefunden')}</p></div><button className="icon-button" type="button" aria-label={t('Schließen')} onClick={onClose}><X size={17}/></button></header>
      <div className="file-search-results" aria-live="polite">
        {items.length?items.map((item,index)=><button type="button" className="file-search-result" key={`${item.offset}-${index}`} onClick={()=>onJump(item)}><TriangleAlert size={15}/><span><strong>{item.text}</strong><small>{t('Zeile {line}',{line:item.line})}</small></span></button>):<div className="image-picker-empty">{t('Keine ungültigen Markierungen gefunden.')}</div>}
      </div>
    </section>
  </div>
}
