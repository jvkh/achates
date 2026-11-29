// Lesemodus ohne React: Bereiche (Verzeichnisse auf erster Ebene), Startseiten und das Inhaltsverzeichnis [!index:…].
// Die Logik bleibt hier, damit sie testbar ist. Die Anzeige liegt in readerView.tsx und App.tsx.

import {indexMarkParts} from './markdownMarkers'

export const ROOT_TAG='root'
// Nur Notizen mit diesem Tag lassen sich als Info-Datei eines Archivs wählen.
export const INFO_TAG='info'
// Tags, die immer als Vorschlag angeboten werden, auch wenn sie im Archiv noch nicht vorkommen. Weitere können hier ergänzt werden.
export const DEFAULT_TAGS=[ROOT_TAG,INFO_TAG]
// Vorlagenordner auf oberster Ebene (wie in server/server.py). Seine Dateien gehören nie in ein Inhaltsverzeichnis.
export const TEMPLATES_DIR='Vorlagen'
export const READER_INDEX_CALLOUT_TYPE='info'
// Leere Zeilen vor und nach den Einträgen, damit der Callout oben und unten Luft hat.
const INDEX_LEADING_LINES=1
const INDEX_TRAILING_LINES=1

// Teilmenge des Baums aus /api/tree, die der Lesemodus braucht.
export type ReaderTreeItem={
  type:'folder'|'note'
  name:string
  path:string
  title?:string
  description?:string
  tags?:string[]
  head?:string
  children?:ReaderTreeItem[]
}

const normalizeTag=(tag:string)=>tag.trim().toLocaleLowerCase()

export function hasAnyTag(item:ReaderTreeItem,tags:string[]){
  return (item.tags||[]).some(tag=>tags.includes(normalizeTag(tag)))
}

// Startseite ist eine Notiz mit dem Tag "root" (ohne Unterschied zwischen Groß- und Kleinschreibung).
export function isRootPage(item:ReaderTreeItem){
  return item.type==='note'&&hasAnyTag(item,[ROOT_TAG])
}

// Anzeigename: Titel, sonst Dateiname bzw. Ordnername.
export function itemLabel(item:ReaderTreeItem){
  return item.title?.trim()||item.name.replace(/\.md$/i,'')
}

// Oberster Abschnitt eines Pfads: das Verzeichnis auf erster Ebene. "" für Notizen direkt in der Wurzel.
export function sectionOf(path:string){
  const slash=path.indexOf('/')
  return slash<0?'':path.slice(0,slash)
}

// Alle Startseiten unterhalb der Liste, auch in Unterverzeichnissen, in Baumreihenfolge.
export function allRootPages(items:ReaderTreeItem[]):ReaderTreeItem[]{
  return items.flatMap(item=>item.type==='folder'?allRootPages(item.children||[]):isRootPage(item)?[item]:[])
}

// Startseiten eines Bereichs. "" steht für die Startseite: nur Startseiten direkt in der Wurzel. Ein Verzeichnis zählt mit allen Unterordnern.
export function rootPagesIn(tree:ReaderTreeItem[],section:string){
  if(!section)return tree.filter(isRootPage)
  const folder=tree.find(item=>item.type==='folder'&&item.path===section)
  return folder?allRootPages(folder.children||[]):[]
}

// Verzeichnisse auf erster Ebene, die mindestens eine Startseite enthalten. Leere Verzeichnisse bieten im Lesemodus nichts an.
export function readerSections(tree:ReaderTreeItem[]){
  return tree.filter(item=>item.type==='folder'&&allRootPages(item.children||[]).length>0)
}

// Nur Seiten mit einem der Tags; ohne Tags alle Seiten. Verzeichnisse bleiben nur, wenn darin etwas übrig ist (auch in Unterverzeichnissen).
export function filterIndexItems(items:ReaderTreeItem[],tags:string[]):ReaderTreeItem[]{
  return items.flatMap(item=>{
    if(item.type==='folder'){
      const children=filterIndexItems(item.children||[],tags)
      return children.length?[{...item,children}]:[]
    }
    return !tags.length||hasAnyTag(item,tags)?[item]:[]
  })
}

// Enthält ein Verzeichnis (auch in Unterverzeichnissen) mindestens eine Notiz?
const containsNote=(item:ReaderTreeItem):boolean=>item.type==='note'||(item.children||[]).some(containsNote)

// Gibt es irgendwo im Baum ein Verzeichnis mit Parallelverzeichnissen, die Notizen enthalten (Unterverzeichnisse eingeschlossen)?
export function hasParallelFiles(items:ReaderTreeItem[]):boolean{
  const withNotes=items.filter(item=>item.type==='folder'&&containsNote(item))
  return withNotes.length>1||items.some(item=>item.type==='folder'&&hasParallelFiles(item.children||[]))
}

// Alle Notizen ohne Verzeichnisse, in Baumreihenfolge.
const notesOnly=(items:ReaderTreeItem[]):ReaderTreeItem[]=>items.flatMap(item=>item.type==='folder'?notesOnly(item.children||[]):[item])

// Was der Inhaltsverzeichnis-Baum zeigt. Ohne Parallelverzeichnisse mit Notizen gibt es keine Verzeichniszeilen, nur die Notizen.
// Gibt es sie, bleibt der Baum erhalten, aber ein Hauptverzeichnis (einziger Ordner auf oberster Ebene) wird nicht angezeigt.
export function indexTreeItems(filtered:ReaderTreeItem[]):ReaderTreeItem[]{
  if(!hasParallelFiles(filtered))return notesOnly(filtered)
  let items=filtered
  while(items.length===1&&items[0].type==='folder')items=items[0].children||[]
  return items
}

export type IndexRow=
  | {kind:'folder';path:string;label:string;depth:number;open:boolean}
  | {kind:'note';path:string;label:string;depth:number}
  | {kind:'empty';label:string}

// Zeilen des Inhaltsverzeichnisses. Verzeichnisse sind Listenelemente; geöffnete zeigen ihren Inhalt eingerückt darunter.
function indexRowsOf(items:ReaderTreeItem[],isOpen:(path:string)=>boolean,depth:number):IndexRow[]{
  return items.flatMap(item=>{
    if(item.type==='note')return [{kind:'note' as const,path:item.path,label:itemLabel(item),depth}]
    const open=isOpen(item.path)
    return [{kind:'folder' as const,path:item.path,label:itemLabel(item),depth,open},...(open?indexRowsOf(item.children||[],isOpen,depth+1):[])]
  })
}

export type IndexBlock={
  ordinal:number        // Nummer der Markierung im Dokument, ab 0
  marker:string         // Originalzeile, wird beim Zurückschreiben wiederhergestellt
  startLine:number      // Kopfzeile des Callouts im Anzeigetext
  rowCount:number       // Zeilen unter der Kopfzeile, eine je Eintrag
  bodyLines:number      // Alle Zeilen unter der Kopfzeile: freie Zeile oben, Einträge, freie Zeile unten
  bodyOffset:number     // Zeichenposition des ersten Eintrags im Anzeigetext (nach der freien Zeile oben)
  rows:IndexRow[]
}

export type ExpandedIndex={content:string;blocks:IndexBlock[]}

const FENCE_OPEN=/^[ \t]*(`{3,}|~{3,})/
const FENCE_CLOSE=/^[ \t]*(`{3,}|~{3,})[ \t]*$/
const fenceCloses=(line:string,token:string)=>{const close=FENCE_CLOSE.exec(line);return Boolean(close&&close[1][0]===token[0]&&close[1].length>=token.length)}

// Ersetzt jede [!index…]-Zeile außerhalb von Codeblöcken durch einen offenen Callout. Je Eintrag steht eine Leerzeile im Callout,
// über die der Viewer die Einträge als DOM-Zeilen legt. Der Quelltext bleibt unverändert; restoreIndexBlocks macht die Ersetzung rückgängig.
export function expandIndexBlocks(content:string,tree:ReaderTreeItem[],options:{title:string;emptyText:string;isOpen:(ordinal:number,path:string)=>boolean}):ExpandedIndex{
  const source=content.split('\n'),out:string[]=[],blocks:IndexBlock[]=[]
  const indexable=tree.filter(item=>!(item.type==='folder'&&item.path===TEMPLATES_DIR))
  let fence:string|null=null,ordinal=0
  for(const line of source){
    if(fence){out.push(line);if(fenceCloses(line,fence))fence=null;continue}
    const open=FENCE_OPEN.exec(line)
    if(open){fence=open[1];out.push(line);continue}
    const mark=indexMarkParts(line)
    if(!mark){out.push(line);continue}
    const current=ordinal++,shown=indexTreeItems(filterIndexItems(indexable,mark.tags))
    const rows:IndexRow[]=shown.length?indexRowsOf(shown,path=>options.isOpen(current,path),0):[{kind:'empty',label:options.emptyText}]
    const startLine=out.length
    out.push(`> [!${READER_INDEX_CALLOUT_TYPE}] ${mark.title||options.title}`)
    const bodyLines=INDEX_LEADING_LINES+rows.length+INDEX_TRAILING_LINES
    for(let index=0;index<bodyLines;index++)out.push('>')
    blocks.push({ordinal:current,marker:line,startLine,rowCount:rows.length,bodyLines,bodyOffset:0,rows})
  }
  const offsets:number[]=[];let position=0
  for(const line of out){offsets.push(position);position+=line.length+1}
  for(const block of blocks)block.bodyOffset=offsets[block.startLine+1+INDEX_LEADING_LINES]??0
  return {content:out.join('\n'),blocks}
}

// Escapen von Text für Markdown: Klammern und Stern/Unterstrich würden sonst Links oder Formatierung auslösen.
const escapeMarkdownText=(text:string)=>text.replace(/[\\[\]*_`]/g,'\\$&')

// Export: dieselben [!index…]-Zeilen als Markdown-Liste. Alle Verzeichnisse sind offen, weil eine exportierte Seite keinen Zustand hat.
// href liefert den Link (Markdown-Ziel) zu einer Notiz; null heißt nur Text, ohne Link.
export function indexExportMarkdown(content:string,tree:ReaderTreeItem[],options:{title:string;emptyText:string;href:(path:string)=>string|null}):string{
  const source=content.split('\n'),out:string[]=[]
  const indexable=tree.filter(item=>!(item.type==='folder'&&item.path===TEMPLATES_DIR))
  let fence:string|null=null
  for(const line of source){
    if(fence){out.push(line);if(fenceCloses(line,fence))fence=null;continue}
    const open=FENCE_OPEN.exec(line)
    if(open){fence=open[1];out.push(line);continue}
    const mark=indexMarkParts(line)
    if(!mark){out.push(line);continue}
    const rows=indexRowsOf(indexTreeItems(filterIndexItems(indexable,mark.tags)),()=>true,0)
    out.push(`> [!${READER_INDEX_CALLOUT_TYPE}] ${mark.title||options.title}`)
    if(!rows.length){out.push(`> ${options.emptyText}`);continue}
    for(const row of rows){
      if(row.kind==='empty')continue
      const label=escapeMarkdownText(row.label)
      const link=row.kind==='note'?options.href(row.path):null
      const text=row.kind==='folder'?`**${label}**`:link===null?label:`[${label}](${link})`
      out.push(`> ${'  '.repeat(row.depth)}- ${text}`)
    }
  }
  return out.join('\n')
}

// Macht die Ersetzung rückgängig: Jeder Block wird wieder zu seiner Markierungszeile. Der Text darf sich dazwischen nur in Zeichen, nicht in der Zeilenzahl, geändert haben.
export function restoreIndexBlocks(displayContent:string,blocks:IndexBlock[]){
  if(!blocks.length)return displayContent
  const lines=displayContent.split('\n')
  for(const block of [...blocks].sort((left,right)=>right.startLine-left.startLine))lines.splice(block.startLine,block.bodyLines+1,block.marker)
  return lines.join('\n')
}
