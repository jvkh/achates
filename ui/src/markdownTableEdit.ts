// Tabellenbearbeitung auf dem Quelltext: Anlegen, Cursorbewegung, Löschen und Verschieben von Zeilen und Spalten.
// Alle Funktionen liefern neuen Text bzw. neue Cursorposition; null heißt: das Standardverhalten des Editors gilt.
import {isTableDelimiter, isTableDelimiterFor, isTableHeaderRow, isTableLineAt, tableSegments, type ColumnAlign} from './markdownBlocks'
import {tableVerticalTarget} from './markdownTable'

export type CellInfo={from:number;to:number;start:number;end:number}
// from/to: Rohsegment zwischen zwei "|"; start/end: Inhalt ohne Leerzeichen (für leere Zellen ist start===end).
type RowInfo={index:number;start:number;end:number;kind:'header'|'delimiter'|'row';cells:CellInfo[];preambleEnd:number}
export type TableInfo={start:number;end:number;firstLine:number;lastLine:number;rows:RowInfo[]}
// Zellenrechteck: Anker und Fokus in Rasterkoordinaten (Zeile 0 = Kopf, danach Datenzeilen; Trennzeile nicht gezählt).
export type TableRect={blockStart:number;anchor:{row:number;column:number};focus:{row:number;column:number}}
export type TableKeyResult={kind:'caret';caret:number}|{kind:'edit';source:string;caret:number}|{kind:'select';start:number;end:number;direction?:'forward'|'backward'}|{kind:'rect';rect:TableRect;caret:number}
type Line={start:number;text:string}

function linesOf(source:string):Line[]{const out:Line[]=[];let start=0;for(const text of source.split('\n')){out.push({start,text});start+=text.length+1}return out}
function lineIndexAt(lines:Line[],offset:number){let index=0;lines.forEach((line,i)=>{if(line.start<=offset)index=i});return index}
function cellInfo(source:string,segment:{from:number;to:number}):CellInfo{
  const raw=source.slice(segment.from,segment.to)
  if(!raw.trim()){const at=segment.from+(raw.length>=2?1:0);return {from:segment.from,to:segment.to,start:at,end:at}}
  return {from:segment.from,to:segment.to,start:segment.from+(raw.length-raw.trimStart().length),end:segment.to-(raw.length-raw.trimEnd().length)}
}

/** Tabelle, zu der die Zeile am Offset gehört: Kopfzeile, auf die direkt die Trennzeile folgt, und alle "|"-Zeilen darunter. */
export function tableAt(source:string,offset:number):TableInfo|null{
  const lines=linesOf(source),current=lineIndexAt(lines,offset)
  if(!isTableLineAt(lines,current))return null
  let top=current;while(top>0&&isTableLineAt(lines,top-1))top--
  let bottom=current;while(bottom<lines.length-1&&isTableLineAt(lines,bottom+1))bottom++
  if(bottom<top+2||!isTableDelimiterFor(lines[top+1].text))return null
  const columns=tableSegments(lines[top].text,lines[top].start).length
  const rows:RowInfo[]=[]
  for(let index=top;index<=bottom;index++){
    const line=lines[index],segments=tableSegments(line.text,line.start),kind=index===top?'header':index===top+1?'delimiter':'row'
    const cells=segments.map(segment=>cellInfo(source,segment))
    // Fehlende Zellen einer Zeile liegen am Zeilenende.
    while(cells.length<columns)cells.push({from:line.start+line.text.length,to:line.start+line.text.length,start:line.start+line.text.length,end:line.start+line.text.length})
    rows.push({index,start:line.start,end:line.start+line.text.length,kind,cells,preambleEnd:segments.length?segments[0].from-1:line.start})
  }
  return {start:lines[top].start,end:lines[bottom].start+lines[bottom].text.length,firstLine:top,lastLine:bottom,rows}
}

/** Zeile (Index in info.rows) und Spalte am Offset: column -1 = Text vor der ersten "|" der Kopfzeile, -2 = Trennzeile. */
export function tableCellAt(info:TableInfo,offset:number):{row:number;column:number}{
  let row=0;info.rows.forEach((candidate,index)=>{if(candidate.start<=offset)row=index})
  const current=info.rows[row]
  if(current.kind==='delimiter')return {row,column:-2}
  // Vor der ersten "|" hat der Cursor nur Platz, wenn dort Text steht (Absatz-Marker der Kopfzeile); sonst gehört er zur ersten Zelle.
  if(current.kind==='header'&&current.preambleEnd>current.start&&offset<=current.preambleEnd)return {row,column:-1}
  let column=0;current.cells.forEach((cell,k)=>{if(cell.from-1<offset)column=k})
  return {row,column:Math.min(column,current.cells.length-1)}
}
const bodyRows=(info:TableInfo)=>info.rows.filter(row=>row.kind==='row')

/** Phantomposition: Cursor am Dokumentende hinter der abschließenden "|" der Tabelle. Dort gibt es noch keine Zeile; Eingaben legen sie an. */
export function tableTail(source:string,caret:number):TableInfo|null{
  if(caret!==source.length)return null
  const info=tableAt(source,caret)
  if(!info||info.end!==source.length)return null
  const cells=info.rows[info.rows.length-1].cells
  return source.length>cells[cells.length-1].to?info:null
}
// Ziel hinter der letzten Zelle der letzten Zeile: die Zeile nach der Tabelle, am Dokumentende die Phantomposition, sonst das Zellende.
function tableExit(source:string,info:TableInfo):number{
  if(info.end<source.length)return info.end+1
  if(tableTail(source,source.length))return source.length
  const cells=info.rows[info.rows.length-1].cells
  return cells[cells.length-1].end
}

// Cursor nach rechts: durch den Text, dann in die nächste Zelle; am Zeilenende in die nächste Zeile oder aus der Tabelle heraus.
function moveRight(source:string,info:TableInfo,caret:number):number|null{
  const {row:rowIndex,column}=tableCellAt(info,caret),row=info.rows[rowIndex]
  if(column===-2)return null
  if(column===-1){if(caret<row.preambleEnd)return caret+1;return row.cells[0].start}
  const cell=row.cells[column]
  // Eine leere Zelle hat keinen Text: der Cursor verlässt sie sofort (auch aus ihrem Leerraum).
  if(cell.start<cell.end){if(caret<cell.start)return cell.start;if(caret<cell.end)return caret+1}
  if(column<row.cells.length-1)return row.cells[column+1].start
  const next=info.rows.find(candidate=>candidate.index>row.index&&candidate.kind!=='delimiter')
  if(next)return next.cells[0].start
  // Die letzte Zelle der letzten Zeile verlässt die Tabelle: in die Zeile danach oder hinter die Tabelle am Dokumentende.
  return tableExit(source,info)
}
// Cursor nach links: spiegelbildlich; am Zeilenanfang in die vorige Zeile, im Kopf in den Text vor der Tabelle.
function moveLeft(info:TableInfo,caret:number):number|null{
  const {row:rowIndex,column}=tableCellAt(info,caret),row=info.rows[rowIndex]
  if(column===-2)return null
  if(column===-1)return caret>info.start?caret-1:info.start>0?info.start-1:0
  const cell=row.cells[column]
  if(cell.start<cell.end){if(caret>cell.end)return cell.end;if(caret>cell.start)return caret-1}
  if(column>0)return row.cells[column-1].end
  const previous=[...info.rows].reverse().find(candidate=>candidate.index<row.index&&candidate.kind!=='delimiter')
  if(previous)return previous.cells[previous.cells.length-1].end
  if(row.preambleEnd>info.start)return row.preambleEnd
  // Kein Text davor und kein Zeilenanfang darüber (Tabelle am Dokumentanfang): der Cursor bleibt in der ersten Zelle.
  return info.start>0?info.start-1:info.rows[0].cells[0].start
}

type TableEdit={source:string;caret:number}

/** Ergebnis einer Tabellentaste; null heißt Standardverhalten. */
export function tableKey(source:string,caret:number,selectionStart:number,selectionEnd:number,key:string,modifiers:{shift?:boolean;ctrl?:boolean;alt?:boolean;meta?:boolean}={}):TableKeyResult|null{
  // Return mit Modifier (Shift/Ctrl/Alt/Meta) fügt in einer Tabelle nie eine Zeile ein.
  if(key==='Enter'&&(modifiers.shift||modifiers.ctrl||modifiers.alt||modifiers.meta)){return tableAt(source,caret)?{kind:'caret',caret}:null}
  // Hinter der Tabelle am Dokumentende: Return legt eine Zeile darunter an, Zeichen beginnen dort eine neue Zeile. Kürzel (Kopieren, Einfügen, Alles markieren) bleiben dem Editor.
  const tail=tableTail(source,caret)
  if(tail&&!modifiers.ctrl&&!modifiers.alt&&!modifiers.meta){
    const cells=tail.rows[tail.rows.length-1].cells,lastCell=cells[cells.length-1]
    if(key==='Enter')return {kind:'edit',source:source+'\n',caret:source.length+1}
    if(key.length===1)return {kind:'edit',source:source+'\n'+key,caret:source.length+2}
    if(key==='Tab')return modifiers.shift?{kind:'select',start:lastCell.start,end:lastCell.end,direction:'forward'}:{kind:'caret',caret}
    if(key==='ArrowLeft'||key==='ArrowUp')return {kind:'caret',caret:lastCell.end}
    if(['Backspace','Delete','ArrowRight','ArrowDown','Home','End'].includes(key))return {kind:'caret',caret}
  }
  // Zeilenanfang und -ende (Home, End, Cmd/Strg+Pfeil) bleiben in der Zelle; Alt+Pfeil springt zellenweise. Der Cursor steht nie vor der ersten oder hinter der letzten "|".
  const tableInfo=tableAt(source,caret)
  if(tableInfo){
    const lineEdge=Boolean(modifiers.meta||modifiers.ctrl)
    const toEnd=key==='End'||(lineEdge&&key==='ArrowRight'),toStart=key==='Home'||(lineEdge&&key==='ArrowLeft')
    if((toStart||toEnd)&&!modifiers.alt){
      const target=cellEdge(tableInfo,caret,toEnd)
      return modifiers.shift?{kind:'select',start:Math.min(caret,target),end:Math.max(caret,target)}:{kind:'caret',caret:target}
    }
    if(modifiers.alt&&!modifiers.ctrl&&!modifiers.meta&&(key==='ArrowLeft'||key==='ArrowRight')){
      const target=key==='ArrowLeft'?moveLeft(tableInfo,caret):moveRight(source,tableInfo,caret)
      return target===null?null:{kind:'caret',caret:target}
    }
  }
  if(key==='Tab'&&tableInfo&&!modifiers.ctrl&&!modifiers.alt&&!modifiers.meta)return tableTab(source,tableInfo,caret,Boolean(modifiers.shift))
  if(modifiers.ctrl||modifiers.alt||modifiers.meta)return null
  if(selectionStart<selectionEnd)return tableSelectionKey(source,selectionStart,selectionEnd,key)
  const info=tableInfo
  // Die Trennzeile ist keine Cursorstation: steht der Cursor doch dort (z. B. durch Klick), springt er in die Kopfzeile; Eingaben haben dort keine Wirkung.
  if(info&&tableCellAt(info,caret).column===-2)return {kind:'caret',caret:delimiterEntry(info,caret)}
  if(key==='Backspace'||key==='Delete')return tableDeleteKey(source,caret,key)
  if(modifiers.shift)return null
  if(key==='ArrowUp'||key==='ArrowDown'){
    const target=tableVerticalTarget(source,caret,key==='ArrowUp'?-1:1)
    return target===null?null:{kind:'caret',caret:target}
  }
  // Links von der Zeile unter der Tabelle: in die letzte Zelle der letzten Zeile (nicht hinter die Pipe).
  if(key==='ArrowLeft'&&caret>0){const above=tableAt(source,caret-1);if(above&&above.end===caret-1){const last=above.rows[above.rows.length-1];return {kind:'caret',caret:last.cells[last.cells.length-1].end}}}
  if(!info)return null
  if(key==='ArrowRight'){const target=moveRight(source,info,caret);return target===null?null:{kind:'caret',caret:target}}
  if(key==='ArrowLeft'){const target=moveLeft(info,caret);return target===null?null:{kind:'caret',caret:target}}
  if(key==='Enter')return tableEnter(source,info,caret)
  // Steht der Cursor (z. B. nach einer Systemtaste) außerhalb einer Zelle, wird er hineingesetzt; ein Zeichen wird dort eingefügt statt verworfen.
  const inside=clampTableCaretToCell(source,caret)
  if(inside!==caret){
    if(key.length!==1)return {kind:'caret',caret:inside}
    const text=key==='|'?'\\|':key
    return {kind:'edit',source:source.slice(0,inside)+text+source.slice(inside),caret:inside+text.length}
  }
  return null
}

// Zeilenanfang (toEnd=false) bzw. -ende innerhalb der Zelle am Cursor; in der Trennzeile die Kopfzelle der Spalte, im Text vor der ersten "|" der Kopfzeile dieser Text.
function cellEdge(info:TableInfo,caret:number,toEnd:boolean):number{
  const {row,column}=tableCellAt(info,caret),current=info.rows[row]
  if(column===-2)return delimiterEntry(info,caret)
  if(column===-1)return toEnd?current.preambleEnd:current.start
  const cell=current.cells[column]
  return toEnd?cell.end:cell.start
}

// Position in der Kopfzeile, die zur Spalte des Cursors in der Trennzeile gehört (Anfang der Zelle).
function delimiterEntry(info:TableInfo,caret:number):number{
  let index=0;info.rows[1].cells.forEach((cell,k)=>{if(cell.from-1<caret)index=k})
  const head=info.rows[0].cells[Math.min(index,info.rows[0].cells.length-1)]
  return head?head.start:info.rows[0].start
}

// Return verhält sich wie Pfeil ab; in der letzten Zeile entsteht eine neue leere Zeile.
// Tab: in die nächste Zelle, am Zeilenende in die erste Zelle der nächsten Zeile; Shift+Tab rückwärts. Der Zellinhalt wird markiert.
// Hinter der letzten Zelle verlässt Tab die Tabelle wie Pfeil rechts (Zeile danach oder Dokumentende); davor bleibt der Cursor stehen.
function tableTab(source:string,info:TableInfo,caret:number,backward:boolean):TableKeyResult{
  const columns=info.rows[0].cells.length,body=info.rows.filter(row=>row.kind!=='delimiter')
  const at=tableCellAt(info,caret)
  // Linear: Zeile * Spalten + Spalte. Von der Trennzeile aus geht Tab in die erste Datenzelle, Shift+Tab in die letzte Kopfzelle.
  const current=at.column===-2?(backward?columns:columns-1):gridRowOf(at.row)*columns+Math.max(0,at.column)
  const target=current+(backward?-1:1)
  if(target<0||target>=body.length*columns)return backward?{kind:'caret',caret}:{kind:'caret',caret:tableExit(source,info)}
  const cell=body[Math.floor(target/columns)].cells[target%columns]
  return {kind:'select',start:cell.start,end:cell.end,direction:'forward'}
}

function tableEnter(source:string,info:TableInfo,caret:number):TableKeyResult{
  const down=tableVerticalTarget(source,caret,1)
  if(down!==null)return {kind:'caret',caret:down}
  const last=info.rows[info.rows.length-1],indent=/^[ \t]*/.exec(source.slice(last.start,last.end))![0],columns=info.rows[0].cells.length
  const insertion='\n'+indent+'|'.repeat(columns+1)
  const next=source.slice(0,info.end)+insertion+source.slice(info.end)
  return {kind:'edit',source:next,caret:info.end+1+indent.length+1}
}

// Backspace/Delete in einer Zelle: nie über die Zellgrenze. Am Rand der Zelle geschieht nichts.
function tableDeleteKey(source:string,caret:number,key:string):TableKeyResult|null{
  const backspace=key==='Backspace'
  const info=tableAt(source,caret)
  if(!info){
    // Von unten mit Backspace bzw. am Tabellenanfang mit Delete: erst markieren, dann löschen.
    const above=caret>0?tableAt(source,caret-1):null
    if(backspace&&above&&above.end===caret-1)return {kind:'select',start:above.start,end:above.end}
    const below=tableAt(source,caret)
    if(!backspace&&below&&below.start===caret)return {kind:'select',start:below.start,end:below.end}
    return null
  }
  if(!backspace&&caret===info.start)return {kind:'select',start:info.start,end:info.end}
  const {row:rowIndex,column}=tableCellAt(info,caret),row=info.rows[rowIndex]
  if(column===-2)return null
  if(column===-1){
    // Text vor der ersten "|" (z. B. [!a:right]): ohne führende Einrückung, nie über die Pipe hinweg.
    const contentStart=row.start+/^[ \t]*/.exec(source.slice(row.start,row.preambleEnd))![0].length
    if(backspace&&caret>contentStart&&caret<=row.preambleEnd)return {kind:'edit',source:source.slice(0,caret-1)+source.slice(caret),caret:caret-1}
    if(!backspace&&caret>=contentStart&&caret<row.preambleEnd)return {kind:'edit',source:source.slice(0,caret)+source.slice(caret+1),caret}
    return {kind:'caret',caret:Math.max(contentStart,Math.min(caret,row.preambleEnd))}
  }
  const cell=row.cells[column]
  const at=Math.min(Math.max(caret,cell.start),cell.end)
  if(backspace){
    if(at<=cell.start)return {kind:'caret',caret:cell.start}
    // Ein escapte "\|" wird als Einheit gelöscht, sonst bliebe ein Backslash vor der nächsten Pipe.
    const width=source[at-1]==='|'&&source[at-2]==='\\'&&at-2>=cell.start?2:1
    return {kind:'edit',source:source.slice(0,at-width)+source.slice(at),caret:at-width}
  }
  if(at>=cell.end)return {kind:'caret',caret:cell.end}
  const width=source[at]==='\\'&&source[at+1]==='|'&&at+1<cell.end?2:1
  return {kind:'edit',source:source.slice(0,at)+source.slice(at+width),caret:at}
}

// Auswahl über eine Tabelle: ganze Tabelle löschen, oder bei Auswahl über mehrere Zellen die betroffenen Spalten leeren.
function tableSelectionKey(source:string,start:number,end:number,key:string):TableKeyResult|null{
  if(key!=='Backspace'&&key!=='Delete')return null
  const startTable=tableAt(source,start),endTable=tableAt(source,Math.max(start,end-1)),info=startTable??endTable
  if(!info)return null
  if(start===info.start&&end===info.end)return deleteTable(source,info)
  // Auswahl umfasst die Tabelle samt mehr Text (etwa Alles markieren): die Auswahl löscht der Editor selbst.
  if(start<=info.start&&end>=info.end)return null
  // Auswahl reicht über die Tabellengrenze: die ganze Tabelle markieren, nicht einzelne Zeichen löschen.
  if(startTable?.start!==info.start||endTable?.start!==info.start)return {kind:'select',start:info.start,end:info.end}
  return null
}

/** Ganze Tabelle entfernen; der Cursor steht dort, wo sie war. */
function deleteTable(source:string,info:TableInfo):TableKeyResult{
  if(info.end<source.length)return {kind:'edit',source:source.slice(0,info.start)+source.slice(info.end+1),caret:info.start}
  const cut=Math.max(0,info.start-1)
  return {kind:'edit',source:source.slice(0,cut),caret:cut}
}

/** Zellen eines Rohsegments in Zeilenform zurückschreiben: Einrückung/Text vor der ersten "|" bleibt, Reihenfolge wie order. */
function rebuildRow(line:Line,source:string,order:number[]):string{
  const segments=tableSegments(line.text,line.start)
  const prefix=line.text.slice(0,segments.length?segments[0].from-1-line.start:line.text.length)
  const raw=segments.map(segment=>source.slice(segment.from,segment.to))
  return prefix+order.filter(k=>k<raw.length).map(k=>'|'+raw[k]).join('')+'|'
}
function arrayMove<T>(items:T[],from:number,to:number){const next=[...items],[moved]=next.splice(from,1);next.splice(to,0,moved);return next}

/** Inhalt aller Zellen des Rechtecks (Rasterkoordinaten) leeren; Kopf- und Datenzeilen, Trennzeile bleibt. */
function clearTableRect(source:string,info:TableInfo,rect:{r1:number;c1:number;r2:number;c2:number}):string{
  const lines=source.split('\n')
  info.rows.forEach((row,index)=>{
    if(row.kind==='delimiter')return
    const grid=index===0?0:index-1
    if(grid<rect.r1||grid>rect.r2)return
    const segments=tableSegments(source.slice(row.start,row.end),row.start)
    const raw=segments.map(segment=>source.slice(segment.from,segment.to)).map((text,k)=>k>=rect.c1&&k<=rect.c2?' ':text)
    const prefix=source.slice(row.start,segments.length?segments[0].from-1:row.end)
    lines[row.index]=prefix+raw.map(text=>'|'+text).join('')+'|'
  })
  return lines.join('\n')
}

/** Zeile verschieben (nur Datenzeilen); to ist der Zielindex in info.rows. Der Cursor folgt der Zeile. */
function moveTableRow(source:string,info:TableInfo,from:number,to:number):TableEdit{
  const body=bodyRows(info),firstBody=body[0].index,lines=source.split('\n')
  const texts=body.map(row=>lines[row.index]),moved=arrayMove(texts,from-2,to-2)
  moved.forEach((text,k)=>{lines[firstBody+k]=text})
  const next=lines.join('\n'),starts=linesOf(next)
  return {source:next,caret:starts[firstBody+to-2].start}
}

/** Spalte verschieben: in allen Zeilen, die Trennzeile eingeschlossen; to ist der Zielindex der Spalte. */
function moveTableColumn(source:string,info:TableInfo,from:number,to:number):TableEdit{
  const lines=source.split('\n'),order=arrayMove(info.rows[0].cells.map((_,k)=>k),from,to)
  for(const row of info.rows)lines[row.index]=rebuildRow({start:row.start,text:source.slice(row.start,row.end)},source,order)
  const next=lines.join('\n'),nextInfo=tableAt(next,info.start)
  // Der Cursor steht in der Kopfzeile an der neuen Position der Spalte.
  return {source:next,caret:nextInfo?nextInfo.rows[0].cells[to].start:info.start}
}

/** Zeile/Spalte-Änderung: neuer Quelltext und die Abbildung einer Zelle (Rasterkoordinaten in info.rows) auf ihre neue Position. */
export type TableMove={source:string;map:(row:number,column:number)=>{row:number;column:number}}
// Neue Position eines Eintrags nach arrayMove(items, from, to).
const shiftIndex=(index:number,from:number,to:number)=>index===from?to:from<index&&index<=to?index-1:to<=index&&index<from?index+1:index

export function tableRowMove(source:string,info:TableInfo,from:number,to:number):TableMove{
  return {source:moveTableRow(source,info,from,to).source,map:(row,column)=>({row:shiftIndex(row,from,to),column})}
}
export function tableColumnMove(source:string,info:TableInfo,from:number,to:number):TableMove{
  return {source:moveTableColumn(source,info,from,to).source,map:(row,column)=>({row,column:shiftIndex(column,from,to)})}
}

const rowCells=(source:string,row:RowInfo)=>tableSegments(source.slice(row.start,row.end),row.start).map(segment=>source.slice(segment.from,segment.to))
// Zeile mit neuen Rohzellen schreiben; Einrückung und Text vor der ersten "|" bleiben.
function rowWithCells(source:string,row:RowInfo,cells:string[]):string{
  const segments=tableSegments(source.slice(row.start,row.end),row.start)
  const prefix=source.slice(row.start,segments.length?segments[0].from-1:row.end)
  return prefix+cells.map(text=>'|'+text).join('')+'|'
}

/** Leere Spalte an Position at einfügen; die Trennzeile bekommt "---". */
export function insertTableColumn(source:string,info:TableInfo,at:number):TableMove{
  const lines=source.split('\n')
  for(const row of info.rows){const cells=rowCells(source,row);cells.splice(at,0,row.kind==='delimiter'?'---':' ');lines[row.index]=rowWithCells(source,row,cells)}
  return {source:lines.join('\n'),map:(row,column)=>({row,column:column>=at?column+1:column})}
}
export function deleteTableColumn(source:string,info:TableInfo,column:number):TableMove{
  const lines=source.split('\n')
  for(const row of info.rows){const cells=rowCells(source,row);cells.splice(column,1);lines[row.index]=rowWithCells(source,row,cells)}
  return {source:lines.join('\n'),map:(row,current)=>({row,column:current>column?current-1:current})}
}

/** Leere Datenzeile vor der Zeile at (Index in info.rows) einfügen; at hinter der letzten Zeile hängt sie unten an. */
export function insertTableRow(source:string,info:TableInfo,at:number):TableMove{
  const lines=source.split('\n'),delimiter=lines[info.rows[1].index],prefix=delimiter.slice(0,Math.max(0,delimiter.indexOf('|')))
  const lineIndex=at<info.rows.length?info.rows[at].index:info.rows[info.rows.length-1].index+1
  lines.splice(lineIndex,0,prefix+'|'+' |'.repeat(info.rows[0].cells.length))
  return {source:lines.join('\n'),map:(row,column)=>({row:row>=at?row+1:row,column})}
}
export function deleteTableRow(source:string,info:TableInfo,row:number):TableMove{
  const lines=source.split('\n')
  lines.splice(info.rows[row].index,1)
  return {source:lines.join('\n'),map:(current,column)=>({row:current>row?current-1:current,column})}
}

/** Cursor folgt dem Text seiner Zelle: Position im neuen Quelltext mit gleichem Abstand zum Zellinhalt; null bei Kopfbereich/Trennzeile. */
export function tableCaretFollow(info:TableInfo,caret:number,next:string,map:TableMove['map']):number|null{
  const at=tableCellAt(info,caret)
  if(at.column<0)return null
  const cell=info.rows[at.row].cells[at.column],offset=Math.min(Math.max(0,caret-cell.start),cell.end-cell.start)
  const nextInfo=tableAt(next,info.start)
  if(!nextInfo)return null
  const target=map(at.row,at.column),row=nextInfo.rows[Math.min(Math.max(0,target.row),nextInfo.rows.length-1)]
  const cellNext=row.cells[Math.min(Math.max(0,target.column),row.cells.length-1)]
  return cellNext.start+Math.min(offset,cellNext.end-cellNext.start)
}

const cellCount=(text:string)=>tableSegments(text,0).length

/** Tabelle anlegen: Kopf- und Trennzeile auf die gleiche Spaltenzahl bringen (die Zeile mit den meisten Spalten zählt),
 *  darunter eine leere Datenzeile einfügen; der Cursor geht in die erste leere Zelle (Kopf zuerst). */
function createTable(source:string,index:number):TableEdit|null{
  const lines=linesOf(source),header=lines[index-1],delimiter=lines[index]
  const complete=delimiter.text.trimEnd().endsWith('|')
  const delimiterText=complete?delimiter.text.trimEnd():delimiter.text.trimEnd()+'|'
  const columns=Math.max(cellCount(header.text),cellCount(delimiterText))
  // Fehlende Zellen werden angehängt: im Kopf und in den Datenzeilen leer (ohne Leerzeichen), in der Trennzeile als Standardspalte.
  const fill=(text:string,cell:string)=>{let out=text.trimEnd();if(!out.endsWith('|'))out+='|';while(cellCount(out)<columns)out+=cell+'|';return out}
  const headerText=fill(header.text,''),delimiterFilled=fill(delimiterText,'---')
  const indent=/^[ \t]*/.exec(delimiter.text)![0]
  const texts=lines.map(line=>line.text)
  texts[index-1]=headerText;texts[index]=delimiterFilled
  texts.splice(index+1,0,indent+'|'.repeat(columns+1))
  const next=texts.join('\n')
  const info=tableAt(next,header.start)
  if(!info)return null
  const empty=info.rows.filter(row=>row.kind!=='delimiter').flatMap(row=>row.cells).find(cell=>cell.start===cell.end)
  return {source:next,caret:empty?empty.start:info.rows[0].cells[0].start}
}

/** Anlegen mit Return auf einer gültigen Trennzeile. Ist die Zeile darüber eine Titelzeile, wird sie Kopf; sonst wird eine leere Kopfzeile eingefügt.
 *  Bestehende Tabellen mit Datenzeilen bleiben unverändert. */
export function tableCreationOnEnter(source:string,caret:number):TableEdit|null{
  const lines=linesOf(source),index=lineIndexAt(lines,caret),delimiter=lines[index]
  if(caret!==delimiter.start+delimiter.text.length||!isTableDelimiter(delimiter.text))return null
  const existing=tableAt(source,caret)
  if(existing&&existing.rows.length>2)return null
  if(index>=1&&isTableHeaderRow(lines[index-1].text))return createTable(source,index)
  // Keine Titelzeile: leere Kopfzeile mit so vielen Zellen wie die Trennzeile davor einfügen, dann wie oben anlegen.
  const indent=/^[ \t]*/.exec(delimiter.text)![0],texts=lines.map(line=>line.text)
  texts.splice(index,0,indent+'|'.repeat(cellCount(delimiter.text)+1))
  return createTable(texts.join('\n'),index+1)
}

/** Ausrichtung einer Spalte in der Trennzeile setzen: ":" für links/zentriert/rechts, "," für Dezimal; die Zahl der "-" bleibt. */
export function setTableColumnAlign(source:string,info:TableInfo,column:number,align:ColumnAlign):TableMove{
  const lines=source.split('\n'),delimiter=info.rows[1],cells=rowCells(source,delimiter)
  while(cells.length<=column)cells.push('---')
  const dashes=cells[column].replace(/[^-]/g,'')||'---'
  const marked={left:`:${dashes}`,center:`:${dashes}:`,right:`${dashes}:`,decimal:`${dashes},`,'':dashes}[align]
  cells[column]=marked
  lines[delimiter.index]=rowWithCells(source,delimiter,cells)
  return {source:lines.join('\n'),map:(row,current)=>({row,column:current})}
}

/** Rasterposition der Zelle am Cursor für Zeilenindex im Modell. */
function gridRowOf(index:number){return index===0?0:index-1}
/** Index in info.rows zu einer Rasterzeile. */
function infoRowOf(row:number){return row===0?0:row+1}
export function tableCellStart(info:TableInfo,row:number,column:number):number{return info.rows[infoRowOf(row)].cells[column].start}

// Nachbarzelle in Pfeilrichtung: waagerecht läuft die Zeile durch, am Zeilenende in die nächste Zeile (und umgekehrt).
// wrap=false: waagerecht bleibt die Auswahl in der Zeile (beim Markieren entstehen sonst unerwartete Rechtecke).
function neighbour(info:TableInfo,row:number,column:number,key:string,wrap=true):{row:number;column:number}|null{
  const rows=info.rows.length-1,columns=info.rows[0].cells.length
  if(key==='ArrowRight'){if(column+1<columns)return {row,column:column+1};if(wrap&&row+1<rows)return {row:row+1,column:0};return null}
  if(key==='ArrowLeft'){if(column>0)return {row,column:column-1};if(wrap&&row>0)return {row:row-1,column:columns-1};return null}
  if(key==='ArrowDown')return row+1<rows?{row:row+1,column}:null
  if(key==='ArrowUp')return row>0?{row:row-1,column}:null
  return null
}

const ARROWS=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']

/** Verlässt ein Zellenrechteck den Tabellenrand: Vorwärts (rechts/unten) reicht die Auswahl bis zum Anfang der Zeile nach der Tabelle, rückwärts bis zum Zeilenende davor. */
function tableBlockExit(source:string,info:TableInfo,key:string):TableKeyResult{
  const end=Math.min(source.length,info.end+1)
  if(key==='ArrowRight'||key==='ArrowDown')return {kind:'select',start:info.start,end,direction:'forward'}
  return {kind:'select',start:Math.max(0,info.start-1),end,direction:'backward'}
}

/** Zellenrechteck per Tastatur: Shift+Pfeil über den Zellrand markiert die angrenzende Zelle; jeder weitere Druck setzt den Fokus um eine Zelle weiter (oder zurück). */
export function tableRectKey(source:string,caret:number,key:string,shift:boolean,rect:TableRect|null):TableKeyResult|null{
  if(rect){
    const info=tableAt(source,caret)
    if(!info||info.start!==rect.blockStart)return null
    const bounds={r1:Math.min(rect.anchor.row,rect.focus.row),c1:Math.min(rect.anchor.column,rect.focus.column),r2:Math.max(rect.anchor.row,rect.focus.row),c2:Math.max(rect.anchor.column,rect.focus.column)}
    if(key==='Backspace'||key==='Delete')return {kind:'edit',source:clearTableRect(source,info,bounds),caret:tableCellStart(info,bounds.r1,bounds.c1)}
    if(shift&&ARROWS.includes(key)){
      const focus=neighbour(info,rect.focus.row,rect.focus.column,key,false)
      // Am Tabellenrand verlässt die Auswahl die Tabelle als Textauswahl (ganze Tabelle bis in die Nachbarzeile).
      if(!focus)return tableBlockExit(source,info,key)
      return {kind:'rect',rect:{...rect,focus},caret:tableCellStart(info,focus.row,focus.column)}
    }
    return null
  }
  if(!shift||!ARROWS.includes(key))return null
  const info=tableAt(source,caret)
  if(!info||tableTail(source,caret))return null
  const {row:index,column}=tableCellAt(info,caret)
  if(column<0||index===1)return null
  const cell=info.rows[index].cells[column],here={row:gridRowOf(index),column}
  // Innerhalb der Zelle läuft die Textauswahl; erst am Zellrand wechselt sie in das Zellenrechteck.
  if(key==='ArrowRight'&&cell.start<cell.end&&caret<cell.end)return null
  if(key==='ArrowLeft'&&cell.start<cell.end&&caret>cell.start)return null
  const focus=neighbour(info,here.row,here.column,key,false)
  // Am Tabellenrand: waagerecht nichts tun (keine native Auswahl über die Pipes); senkrecht geht der Druck an die Zeilenbewegung, die die Tabelle verlässt.
  if(!focus)return key==='ArrowLeft'||key==='ArrowRight'?{kind:'caret',caret}:null
  return {kind:'rect',rect:{blockStart:info.start,anchor:here,focus},caret:tableCellStart(info,focus.row,focus.column)}
}

/** Native Eingaben (Ausschneiden, Einfügen, Wortlöschen, Überschreiben einer Auswahl) dürfen in einer Tabelle kein "|" entfernen oder einfügen.
 *  Liefert false, wenn die Änderung ein "|" einer Tabelle berührt; der Aufrufer verwirft sie dann. */
export function tablePipeGuard(previous:string,next:string):boolean{
  if(previous===next)return true
  const limit=Math.min(previous.length,next.length)
  let prefix=0;while(prefix<limit&&previous[prefix]===next[prefix])prefix++
  let suffix=0;while(suffix<limit-prefix&&previous[previous.length-1-suffix]===next[next.length-1-suffix])suffix++
  const removedEnd=previous.length-suffix,removed=previous.slice(prefix,removedEnd),inserted=next.slice(prefix,next.length-suffix)
  if(!removed.includes('|')&&!inserted.includes('|'))return true
  // Betroffen ist nur eine Änderung, die eine Zeile einer Tabelle berührt. Wird die Tabelle vollständig ersetzt (Alles markieren), ist das kein Eingriff in ihre Struktur.
  let start=0
  for(const text of previous.split('\n')){
    const end=start+text.length
    const table=start<=removedEnd&&end>=prefix?tableAt(previous,start):null
    if(table&&!(prefix<=table.start&&removedEnd>=table.end))return false
    start=end+1
  }
  return true
}

/** Ein eingegebenes "|" innerhalb einer Zelle wird als "\\|" escapte, damit die Tabelle erhalten bleibt. Null, wenn es kein solches Zeichen ist. */
export function tablePipeEscape(previous:string,next:string,caret:number):TableEdit|null{
  if(next.length!==previous.length+1)return null
  const at=caret-1
  if(at<1||next[at]!=='|'||next.slice(0,at)!==previous.slice(0,at)||next.slice(at+1)!==previous.slice(at))return null
  // Schon escapte (Backslash davor): nichts tun.
  if(next[at-1]==='\\')return null
  const info=tableAt(next,at)
  if(!info)return null
  const inside=info.rows.some(row=>row.kind!=='delimiter'&&row.cells.some(cell=>at>=cell.from&&at<cell.to))
  if(!inside)return null
  return {source:next.slice(0,at)+'\\'+next.slice(at),caret:at+2}
}

/** Eingabe (Einfügen, Diktat) hinter der Tabelle am Dokumentende beginnt in einer neuen Zeile; sonst null. */
export function tableTailInsert(previous:string,next:string):string|null{
  if(next.length<=previous.length||!next.startsWith(previous)||!tableTail(previous,previous.length))return null
  return previous+'\n'+next.slice(previous.length)
}

/** Mausklick in einer Tabelle: die Position wird in den Inhalt der Zelle gelegt, die sie trifft (nie hinter die Pipe). Hinter der Tabelle am Dokumentende bleibt sie stehen. */
export function clampTableCaretToCell(source:string,offset:number):number{
  if(tableTail(source,offset))return offset
  const info=tableAt(source,offset)
  if(!info)return offset
  const {row:index,column}=tableCellAt(info,offset),row=info.rows[index]
  if(column===-2)return delimiterEntry(info,offset)
  if(column===-1)return Math.min(Math.max(offset,row.start),row.preambleEnd)
  // Bis zur Pipe statt nur bis zum Textende: ein eben getipptes Leerzeichen am Zellende bleibt vor dem Cursor.
  const cell=row.cells[column]
  return Math.min(Math.max(offset,cell.from),cell.to)
}
