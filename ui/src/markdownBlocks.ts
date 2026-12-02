// Gemeinsamer Blockparser: zerlegt eine Notiz rekursiv in Blöcke und Inline-Knoten.
// Jeder Knoten kennt seine Position im Quelltext (span), damit Export und Editor aus demselben Baum arbeiten können.
import type {ExtendedMarkdownOptions, RuleStyle} from './MarkdownCanvasEditor'
import {FOOTNOTE_DEFINITION_LINE,FOOTNOTE_REFERENCE,footnoteLabelText} from './footnoteTokens'
import {ALIGN_LEAD,CALLOUT_HEAD_SOURCE,HEADING_SEP_SOURCE,HEADING_TAB_SEP_SOURCE,MARK_RUN_SOURCE,TASK_BOX_SOURCE,TaskState,colorSpec,columnEndAfterQuoteAt,columnEndAtLineTail,columnMarkOf,type ColumnWidth,keepColorFrom,normalizeTaskState,quoteLeadOf,readColorMark,readColorReset,readLeadingMarks} from './markdownMarkers'

type Span={start:number;end:number}
export type ColorSpec={foreground:string;background:string;invalid:boolean;persistent:boolean}
type ParseOptions={
  extended:ExtendedMarkdownOptions
  ruleStyles:{equals:RuleStyle;hyphens:RuleStyle;asterisks:RuleStyle}
  isCssColor:(value:string)=>boolean
}
// Eine Zeile bzw. ein Textstück mit der Position seines ersten Zeichens in der Notiz.
// afterText: die Markierungszeile hat Text davor ("Text [!colend]"), der als eigene Zeile davor steht.
type Piece={text:string;start:number;quoted?:true;inline?:true;afterText?:true}
// Text eines Abschnitts; at[i] ist die Position des Zeichens i in der Notiz.
type Source={text:string;at:number[]}

export type Inline=
  | {kind:'text';text:string;span:Span}
  | {kind:'code';text:string;span:Span}
  | {kind:'image';alt:string;target:string;align:string;width:number;height:number;span:Span}
  | {kind:'wiki';text:string;target:string;span:Span}
  | {kind:'link';href:string;children:Inline[];span:Span}
  | {kind:'color';color:ColorSpec;children:Inline[];span:Span}
  | {kind:'format';tag:'strong'|'del'|'sup'|'sub'|'em';children:Inline[];span:Span}
  | {kind:'math';tex:string;span:Span}

// Inhalt eines Eintrags: Fließtext in text, danach Blöcke (Absätze, Callouts, Zitate, Unterlisten) in Quellreihenfolge.
// indent: Einrückung eines obersten Eintrags (Tab/Leerzeichen vor dem Aufzählungszeichen); verschachtelte Einträge ergeben sich aus der Verschachtelung.
export type ListItem={span:Span;ordered:boolean;delimiter:'.'|')';start:number;number:number;check:TaskState|null;align:string;color:ColorSpec|null;indent:string;text:Inline[];blocks:Block[]}

export type Block=
  | {kind:'blank';span:Span;colored:ColorSpec|null}
  | {kind:'paragraph';span:Span;align:string;indent:string;color:ColorSpec|null;text:Inline[]}
  | {kind:'heading';span:Span;level:number;align:string;color:ColorSpec|null;tabs:number;text:Inline[]}
  | {kind:'rule';span:Span;style:'single'|'double'|'dashed'|'dotted';color:ColorSpec|null}
  | {kind:'quote';span:Span;align:string;color:ColorSpec|null;children:Block[]}
  | {kind:'list';span:Span;items:ListItem[]}
  // color: Einzelfarbe vor der Markierung, sie zeichnet den Codeblock selbst; band: Dauerfarbe, sie färbt nur den Bereich um den Rahmen.
  | {kind:'code';span:Span;language:string;marker:''|'+'|'-';source:string;color:ColorSpec|null;band:ColorSpec|null;closed:boolean}
  // indent: Einrückung der Callout-Zeile (Tabs/Leerzeichen vor dem Kopf), wie bei Absätzen und Tabellen.
  | {kind:'callout';span:Span;type:string;icon:string;shadow:boolean;marker:''|'+'|'-';title:Inline[];titleAlign:string;indent:string;color:ColorSpec|null;titleColor:ColorSpec|null;frame:ColorSpec|null;environment:ColorSpec|null;children:Block[]}
  // band: Dauerfarbe, die vor der Fußnote gilt; sie färbt die Fläche um die Box, color nur die Box selbst.
  | {kind:'footnote';span:Span;label:string;color:ColorSpec|null;band:ColorSpec|null;children:Block[]}
  | {kind:'math';span:Span;tex:string;color:ColorSpec|null}
  // Spaltenabschnitt "[!col]" … "[!colend]": jede Spalte ist eine eigene Blockfolge (nebeneinander dargestellt).
  // marks: Position und Art der Markierungszeilen dieses Abschnitts (Start, Umbrüche, Ende), damit der Editor die Spaltenränder zeichnet.
  // rules: je Spalte true bei "|" an ihrer Markierung ("[!col|]", "[!colbreak|]"); dann zeichnet der Editor eine Linie an der rechten Kante dieser Spalte.
  // widths: Breite je Spalte aus "[!col:W]" und "[!colbreak:W]" (Pixel oder %); null, wenn die Spalte keine Angabe hat. Fehlt sie überall, bleibt das Feld leer.
  // forced: bei "[!col:!…]" bleiben die Spalten auch auf schmalen Bildschirmen nebeneinander.
  | {kind:'columns';span:Span;rules:boolean[];widths?:Array<ColumnWidth|null>;forced?:boolean;columns:Block[][];marks:Array<{start:number;kind:'start'|'break'|'end';text?:boolean}>}
  // band: Dauerfarbe in Kraft für den Hintergrund um die Tabelle (auch wenn die Tabelle selbst eine Einzelfarbe hat).
  // indent: Einrückung der ersten Tabellenzeile; align: Blockausrichtung wie bei Absätzen; columns: Ausrichtung je Spalte aus der Trennzeile ("decimal": am Komma ausgerichtet).
  | {kind:'table';span:Span;indent:string;align:string;columns:ColumnAlign[];head:Inline[][];rows:Inline[][][];color:ColorSpec|null;band:ColorSpec|null;cellColors:Array<Array<ColorSpec|null>>}

// persistent: Dauerfarbe bis zum Zurücksetzen; active: Einzelfarbe, die nur bis zum Absatzende bzw. bis zum nächsten Block gilt.
// inList: Schachtelungstiefe der Listen; Einrückung innerhalb eines Listeneintrags gehört zur Struktur und bleibt immer erhalten.
// alignPersistent: Dauerausrichtung ab [!a:right+] bis [!a]; wirkt auf alle folgenden Blöcke, außer eine eigene Markierung steht davor.
type State={opt:ParseOptions;ext:ExtendedMarkdownOptions;persistent:ColorSpec|null;active:ColorSpec|null;alignPersistent:string;inList:number}
// Einrückung von Absätzen, Callouts und Tabellen wird nur übernommen, wenn die Option es verlangt oder der Block in einer Liste steht.
const keepsIndent=(st:State)=>st.ext.indentation||st.inList>0
type ColorMode='text'|'callout'|'fence'|'block'
// persistent: die letzte Dauerfarbe [!C+:…] der Zeile; sie bleibt auch dann erhalten, wenn danach eine Einzelfarbe [!C:…] folgt.
// alignPersistent: null ohne Dauerausrichtungs-Markierung, '' bei [!a], sonst die Ausrichtung von [!a:x+].
type Marked={lead:string;rest:string;src:Source;align:string;alignPersistent:string|null;color:ColorSpec|null|'reset';persistent:ColorSpec|null}

const CALLOUT_TYPES:Record<string,true>={tile:true,note:true,abstract:true,summary:true,tldr:true,info:true,todo:true,tip:true,hint:true,important:true,success:true,check:true,done:true,question:true,help:true,faq:true,warning:true,caution:true,attention:true,failure:true,fail:true,missing:true,danger:true,error:true,bug:true,example:true,quote:true,cite:true}
export const CALLOUT_LABELS:Record<string,string>={tile:'Kachel',note:'Notiz',abstract:'Zusammenfassung',summary:'Zusammenfassung',tldr:'Kurzfassung',info:'Info',todo:'Aufgabe',tip:'Tipp',hint:'Hinweis',important:'Wichtig',success:'Erfolg',check:'Erledigt',done:'Erledigt',question:'Frage',help:'Hilfe',faq:'FAQ',warning:'Warnung',caution:'Vorsicht',attention:'Achtung',failure:'Fehler',fail:'Fehler',missing:'Fehlt',danger:'Gefahr',error:'Fehler',bug:'Fehlerbericht',example:'Beispiel',quote:'Zitat',cite:'Zitat'}

// Ein ">" direkt vor "=" ist die Ligatur ">=" und kein Zitat (wie in der Leseansicht).
const QUOTE_LINE=/^\s*>(?!=)/
const isListItem=(line:string)=>/^[ \t]*([-+*]|\d+[.)])(?:[ \t]+|$)/.test(line)
// Überschrift: bis Ebene 6, danach Leerzeichen oder Zeilenende (wie in Obsidian).
const HEADING_OPEN=/^\s{0,3}(#{1,6})(?!#)(?:[ \t]+|$)/
const HEADING_LINE=new RegExp(String.raw`^\s{0,3}(#{1,6})(?!#)${HEADING_SEP_SOURCE}(.*?)\s*#*\s*$`)
const HEADING_LINE_TABS=new RegExp(String.raw`^\s{0,3}(#{1,6})(?!#)${HEADING_TAB_SEP_SOURCE}(.*?)\s*#*\s*$`)
const isHeading=(line:string)=>HEADING_OPEN.test(line)
const RULE_LINE=/^\s*(={3,}|-{3,}|\*{3,})\s*$/
// Fußnoten-Definition "[^name]: Text": beginnt am Zeilenanfang, reicht bis zur nächsten Leerzeile.
const FOOTNOTE_START=FOOTNOTE_DEFINITION_LINE
// Ausrichtungsmarken am Zeilenanfang vor einer Fußnote (ALIGN_LEAD aus markdownMarkers), z. B. "[!a:center+] [^1]: …".
// Callout-Kopf: ">" mit optionalen Markierungen, "[!typ]" und optional "+" oder "-" direkt dahinter.
// Die Kennung endet vor einem Leerzeichen oder am Zeilenende; ohne diesen Abschluss ist es kein Callout.
const CALLOUT_HEADER=new RegExp(String.raw`^[ \t]*>[ \t]?((?:${MARK_RUN_SOURCE})*)${CALLOUT_HEAD_SOURCE}(?=[ \t]|$)`,'i')
// Tabelle: Zeilen beginnen nach optionaler Einrückung mit "|"; die zweite Zeile ist die Trennzeile ("|:---|---:|").
// Zelle der Trennzeile: optionale Doppelpunkte für links/zentriert/rechts, ein Komma ("--,") für Dezimalausrichtung; mindestens ein "-".
const TABLE_ROW=/^[ \t]*\|/
const TABLE_DELIMITER=/^[ \t]*\|[ \t]*:?(?=[-,]*-)-*,?-*:?[ \t]*(\|[ \t]*:?(?=[-,]*-)-*,?-*:?[ \t]*)*\|?[ \t]*$/

function sub(src:Source,from:number,to:number):Source{return {text:src.text.slice(from,to),at:src.at.slice(from,to)}}
function spanOf(src:Source,from:number,to:number):Span{
  if(to<=from)return {start:src.at[from]??0,end:src.at[from]??0}
  return {start:src.at[from],end:src.at[to-1]+1}
}
function pieceSource(piece:Piece):Source{return {text:piece.text,at:Array.from(piece.text,(_,k)=>piece.start+k)}}
// Trennstellen einer Tabellenzeile (absolute Positionen der Zeichen "|"); "\\|" und "|" in Code-Spans trennen nicht.
// Jedes Segment liegt zwischen zwei Trennstellen; ein leerer Rest hinter der letzten "|" zählt nicht als Spalte.
export function tableSegments(text:string,start:number):Array<{from:number;to:number}>{
  const pipes:number[]=[];let inCode=false
  for(let k=0;k<text.length;k++){
    if(text[k]==='\\'){k++;continue}
    if(text[k]==='`')inCode=!inCode
    else if(text[k]==='|'&&!inCode)pipes.push(k)
  }
  const segments=pipes.map((pipe,index)=>({from:start+pipe+1,to:start+(index+1<pipes.length?pipes[index+1]:text.length)}))
  if(pipes.length>1&&text.slice(pipes[pipes.length-1]+1).trim()==='')segments.pop()
  return segments
}
export const isTableDelimiter=(text:string)=>TABLE_DELIMITER.test(text)
// Ausrichtung einer Spalte aus ihrer Trennzellen-Markierung; das Komma hat Vorrang (Dezimalausrichtung).
export type ColumnAlign='left'|'center'|'right'|'decimal'|''
export const delimiterAlign=(cell:string):ColumnAlign=>{if(cell.includes(','))return 'decimal';const left=cell.startsWith(':'),right=cell.endsWith(':');return left&&right?'center':right?'right':left?'left':''}
const isTableRow=(text:string)=>TABLE_ROW.test(text)
// Kopfzeile mit Präfix ("[!a:right] | a |"): die Ausrichtungs- bzw. Farbmarker vor der ersten "|" gehören zur Kopfzeile.
const TABLE_PREFIX=new RegExp(String.raw`^[ \t]*(?:${MARK_RUN_SOURCE})+`,'i')
export const isTableHeaderRow=(text:string)=>TABLE_ROW.test(text.replace(TABLE_PREFIX,''))
// Zeile i gehört zu einer Tabelle: eine "|"-Zeile oder eine Kopfzeile (auch mit Präfix) direkt über der Trennzeile.
export const isTableLineAt=(lines:Array<{text:string}>,i:number)=>isTableRow(lines[i].text)||(i+1<lines.length&&isTableDelimiter(lines[i+1].text)&&isTableHeaderRow(lines[i].text))
// Eine Trennzeile gehört nur zur Kopfzeile, wenn sie gleich viele Zellen hat (sonst bleibt z. B. "|-" Text, bis die Zeile vollständig ist).
// Eine Tabelle braucht Kopf, Trennzeile und mindestens eine Zeile; eine Trennzeile ohne Zeilen darunter ist noch im Bau.
export const isTableDelimiterFor=(delimiter:string)=>TABLE_DELIMITER.test(delimiter)
// Zellen einer Tabellenzeile mit getrimmtem Text und Position des ersten Zeichens.
function tableCells(line:Piece):Piece[]{
  return tableSegments(line.text,line.start).map(seg=>{const raw=line.text.slice(seg.from-line.start,seg.to-line.start),lead=raw.length-raw.trimStart().length;return {text:raw.trim(),start:seg.from+lead}})
}
// Zellenfarbe "[!C:fg:bg]" bzw. "[!C+:fg:bg]" am Anfang des Zellentextes; "[!C]" löscht die Dauerfarbe. Die Markierungen werden nicht mitgezeichnet.
// Einzelfarbe gilt nur für diese Zelle; Dauerfarbe ("+") gilt für alle Folgezellen der Tabelle, bis sie ersetzt oder zurückgesetzt wird.
function cellContent(cell:Piece,st:State,carried:{persistent:ColorSpec|null}):{color:ColorSpec|null;inline:Inline[]}{
  const resetLength=st.ext.textColors?readColorReset(cell.text):0,match=st.ext.textColors&&!resetLength?readColorMark(cell.text,st.opt.isCssColor):null
  if(resetLength)carried.persistent=null
  const own=match?keepColorFrom(match.color,carried.persistent):null
  if(own?.persistent)carried.persistent=own
  // Eigene Einzelfarbe hat Vorrang vor der Dauerfarbe.
  return {color:own??carried.persistent,inline:parseInline(pieceSource(cell),resetLength||match?.length||0,cell.text.length,st)}
}
function joinPieces(pieces:Piece[]):Source{
  let text='';const at:number[]=[]
  pieces.forEach((piece,k)=>{
    if(k){text+='\n';at.push(pieces[k-1].start+pieces[k-1].text.length)}
    for(let c=0;c<piece.text.length;c++){text+=piece.text[c];at.push(piece.start+c)}
  })
  return {text,at}
}

// Liest Ausrichtung und Farbe am Zeilenanfang; rest behält die Einrückung, src bildet auf die Notiz ab.
function readMarkers(line:Piece,st:State):Marked{
  const lead=/^[ \t]*/.exec(line.text)![0]
  const body=line.text.slice(lead.length)
  const marks=readLeadingMarks(body,{alignment:st.ext.alignment,textColors:st.ext.textColors},st.opt.isCssColor)
  // In Blöcken heißt "block" im Baum "justify" (CSS text-align).
  const blockAlign=(value:string)=>value==='block'?'justify':value
  const align=blockAlign(marks.align),alignPersistent=marks.alignPersistent===null?null:blockAlign(marks.alignPersistent)
  const remaining=body.slice(marks.length)
  const rest=lead+remaining
  const bodyStart=line.start+lead.length+marks.length
  const at=Array.from(rest,(_,k)=>k<lead.length?line.start+k:bodyStart+(k-lead.length))
  return {lead,rest,src:{text:rest,at},align,alignPersistent,color:marks.color,persistent:marks.persistent}
}

// Dauerausrichtung übernehmen: [!a:x+] setzt sie neu, [!a] löscht sie; einfache [!a:x] gilt nur für die Zeile.
function applyAlignPersistent(marked:Marked,st:State){if(marked.alignPersistent!==null)st.alignPersistent=marked.alignPersistent}

// Callout-Kopf "[!type+/-] Titel"; titleIndex zeigt auf den Titel im übergebenen Text.
function calloutHeader(text:string,st:State):{type:string;icon:string;shadow:boolean;marker:''|'+'|'-';title:string;titleIndex:number;color:ColorSpec|null}|null{
  if(!st.ext.callouts)return null
  const m=CALLOUT_HEADER.exec(text)
  if(!m)return null
  // Gruppen: 1 Markierungen davor, 2 Typ, 3 Symbol, 4 "shadow", 5 Zustand.
  const type=m[2].toLowerCase()
  if(!CALLOUT_TYPES[type]||['left','right','center','block'].includes(type))return null
  // Das erste Leerzeichen nach der Kennung gehört zur Kennung, der Rest ist der Titel.
  const separator=/^[ \t]/.test(text.slice(m[0].length))?1:0
  let titleIndex=m[0].length+separator
  let title=text.slice(titleIndex)
  let color:ColorSpec|null=null
  const colorMatch=st.ext.textColors?readColorMark(title,st.opt.isCssColor):null
  if(colorMatch){color=keepColorFrom(colorMatch.color,st.persistent);title=title.slice(colorMatch.length);titleIndex+=colorMatch.length}
  const lead=title.length-title.trimStart().length
  titleIndex+=lead
  return {type,icon:m[3]??'',shadow:m[4]!==undefined,marker:(m[5]||'') as ''|'+'|'-',title:title.trim(),titleIndex,color}
}

// Farbe einer Zeile wie in der Leseansicht: eigene Markierung, sonst Dauerfarbe und (je nach Blockart) die Einzelfarbe.
// Überschriften, Listen, Regeln und Endmarkierungen beenden die Einzelfarbe; Fließtext und Zitate erben sie.
function blockColorOf(marked:Marked,st:State,mode:ColorMode):ColorSpec|null{
  const previousPersistent=st.persistent
  // Nur [!C+:…] setzt die Dauerfarbe neu; [!C:…] gilt nur für diesen Absatz und lässt die Dauerfarbe unberührt.
  if(marked.persistent)st.persistent=keepColorFrom(marked.persistent,previousPersistent)
  if(marked.color==='reset'){st.persistent=null;st.active=null;return null}
  if(marked.color){
    // "*" bezieht sich auf die Farbe vor der Markierung: bei [!C+:…] die bisherige Dauerfarbe, sonst die geerbte Farbe.
    const own=keepColorFrom(marked.color,marked.color.persistent?previousPersistent:(mode==='block'?null:st.active)||st.persistent)
    st.active=mode==='text'?own:null
    return own
  }
  // Eine Einzelfarbe des laufenden Absatzes hat Vorrang vor der Dauerfarbe.
  const inherited=(mode==='block'?null:st.active)||st.persistent
  if(mode==='fence'||mode==='block')st.active=null
  return inherited
}

function colorModeOf(rest:string,st:State):ColorMode{
  const text=rest.trimStart()
  if(/^(`{3,}|~{3,})/.test(text))return 'fence'
  if(isHeading(text)||isListItem(text)||/^(={3,}|-{3,})\s*$/.test(text))return 'block'
  if(calloutHeader(text,st))return 'callout'
  return 'text'
}

function startsBlock(line:Piece,st:State):boolean{
  const marked=readMarkers(line,st),rest=marked.rest.trimStart()
  // Eine Zeile mit eigener Farbe beginnt einen neuen Absatz, damit ihre Farbe für diesen gilt.
  return Boolean(marked.color)||Boolean(marked.align)||marked.alignPersistent!==null||FOOTNOTE_START.test(line.text)||Boolean(columnMarkOf(line.text,st.ext.columns))||/^\$\$(.*\$\$\s*|\s*)$/.test(rest)||/^(`{3,}|~{3,})/.test(rest)||isHeading(rest)||QUOTE_LINE.test(rest)||isListItem(rest)||/^(={3,}|-{3,}|\*{3,})\s*$/.test(rest)||Boolean(calloutHeader(rest,st))
}

function ruleStyle(marker:string,st:State):'single'|'double'|'dashed'|'dotted'|'hidden'{
  return marker[0]==='='?st.opt.ruleStyles.equals:marker[0]==='*'?st.opt.ruleStyles.asterisks:st.opt.ruleStyles.hyphens
}

// Parst eine Folge von Zeilen (Notiz oder Abschnitt) in Blöcke.
// Markierung mit Text dahinter ("[!col] Text", "[!colbreak] Text", "[!colend] Text"): die Zeile wird vor dem Lesen geteilt, damit Markierung und Text getrennte Zeilen sind. Der Text folgt in der Reihenfolge der Quelle (erste Zeile der Spalte bzw. Block nach dem Abschnitt).
// Zeilen mit "[!colend]" am Zeilenende (nach Text) werden vorher geteilt: der Text davor ist eine eigene Zeile der Spalte, die Markierung steht danach allein.
// Code-Blöcke und Display-Formeln bleiben unverändert.
function splitColumnEnds(lines:Piece[],columns:boolean):Piece[]{
  if(!columns)return lines
  const out:Piece[]=[]
  // Rekursiv: Spaltenmarkierungen dürfen direkt hintereinander stehen ("[!col][!colbreak]Text").
  // In einem Zitat ist das ">" der Zeile schon entfernt: "[!col] >>[!note:x]" meint dann "> >[!note:x]", also eine Ebene tiefer. Darum verliert der Rest ein ">". Steuercodes davor (z. B. "[!C:…] >>") bleiben stehen.
  const QUOTED_REST=/^((?:\[![^\]\n]*\][ \t]*)*)>/
  const splitRest=(line:Piece):Piece[]=>{
    const mark=columnMarkOf(line.text,columns)
    if(!mark||mark.rest==='')return [line]
    const quote=line.quoted?QUOTED_REST.exec(mark.rest):null
    const rest=quote?quote[1]+mark.rest.slice(quote[0].length):mark.rest
    const restStart=line.start+mark.restStart+(quote?quote[1].length:0)
    return [{text:line.text.slice(0,mark.restStart).trimEnd(),start:line.start},...splitRest({text:rest,start:restStart,inline:true})]
  }
  let fence:string|null=null,math=false
  for(const line of lines){
    const text=line.text
    if(fence){if(new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`).test(text))fence=null;out.push(line);continue}
    if(math){if(text.trim()==='$$')math=false;out.push(line);continue}
    const open=/^\s*(`{3,}|~{3,})/.exec(text)
    if(open){fence=open[1];out.push(line);continue}
    if(text.trim()==='$$'){math=true;out.push(line);continue}
    // "[!colend]" mitten in der Zeile: Text davor gehört noch zur letzten Spalte, alles danach liegt außerhalb der Spalten.
    const inner=columns?/\[!colend\][ \t]*\S/i.exec(text):null
    if(inner&&inner.index>0&&text.slice(0,inner.index).trim()!==''){
      const lead=quoteLeadOf(text)
      out.push(...splitRest({...line,text:text.slice(0,inner.index).trimEnd()}),...splitRest({text:lead+text.slice(inner.index),start:line.start+inner.index-lead.length,afterText:true}))
      continue
    }
    const at=columnEndAtLineTail(text,columns)
    if(at<0){out.push(...splitRest(line));continue}
    // Der abgetrennte Teil behält das ">" der Zeile: sonst bricht ein Callout oder Zitat davor ab. Der Text beginnt im Quelltext bei "at", daher zeigt start auf das Präfix davor.
    const lead=quoteLeadOf(text)
    out.push(...splitRest({text:text.slice(0,at).trimEnd(),start:line.start}),...splitRest({text:lead+text.slice(at),start:line.start+at-lead.length,...(text.slice(0,at).trim()!==''?{afterText:true}:{})}))
  }
  return out
}

function parseBlocks(input:Piece[],st:State):Block[]{
  const lines=splitColumnEnds(input,st.ext.columns)
  const out:Block[]=[]
  let i=0
  const blockSpan=(from:number,to:number):Span=>({start:lines[from].start,end:lines[to-1].start+lines[to-1].text.length})
  while(i<lines.length){
    if(!lines[i].text.trim()){
      // Leerzeilen tragen nur die Dauerfarbe; eine Einzelfarbe endet mit ihrem Absatz.
      st.active=null
      out.push({kind:'blank',span:{start:lines[i].start,end:lines[i].start+lines[i].text.length},colored:st.persistent})
      i++
      continue
    }
    // Ausrichtungsmarken vor der Fußnote gelten wie bei jedem anderen Block: sie werden gelesen, bevor die Kennung geprüft wird.
    const alignLead=st.ext.alignment?ALIGN_LEAD.exec(lines[i].text)?.[0]??'':''
    const footnote=FOOTNOTE_START.exec(lines[i].text.slice(alignLead.length))
    if(footnote){
      if(alignLead)applyAlignPersistent(readMarkers(lines[i],st),st)
      // Der Text hinter dem Doppelpunkt und alle folgenden Zeilen bis zur Leerzeile bilden den Inhalt.
      const start=i,pieces:Piece[]=[]
      // Optionale Farbe direkt nach dem Doppelpunkt, z.B. "[^1]: [!C:white:#2b6cb0]"; sie gilt für den Rahmen.
      const colorMatch=readColorMark(footnote[2],st.opt.isCssColor),bodyText=footnote[2].slice(colorMatch?colorMatch.length:0)
      const color=colorMatch?keepColorFrom(colorMatch.color,st.persistent):null
      if(bodyText.trim())pieces.push({text:bodyText,start:lines[i].start+lines[i].text.length-bodyText.length})
      i++
      // Folgezeilen gehören nur dazu, wenn sie mit Tab eingerückt sind; eine Leerzeile davor ist erlaubt.
      // Eine neue "[^"-Zeile beginnt immer eine neue Fußnote.
      let last=i
      for(;;){
        while(i<lines.length&&lines[i].text.trim()&&/^\t/.test(lines[i].text)&&!FOOTNOTE_START.test(lines[i].text)){pieces.push(footnoteLine(lines[i]));i++}
        last=i
        let next=i
        while(next<lines.length&&!lines[next].text.trim())next++
        if(next===i||next>=lines.length||!/^\t/.test(lines[next].text)||FOOTNOTE_START.test(lines[next].text))break
        while(i<next)pieces.push(lines[i++])
      }
      i=last
      st.active=null
      // Die Dauerausrichtung wirkt nicht in der Fußnote, läuft aber danach weiter.
      const outerAlign=st.alignPersistent
      st.alignPersistent=''
      const children=parseBlocks(pieces,st)
      st.alignPersistent=outerAlign
      out.push({kind:'footnote',span:blockSpan(start,i),label:footnote[1],color,band:st.persistent,children})
      continue
    }
    // Steuercodes am Zeilenanfang gelten für jede Zeile gleich, also auch vor "[!col]" ("[!C+:…] [!col]").
    const marked=readMarkers(lines[i],st)
    const rest=marked.rest
    applyAlignPersistent(marked,st)
    const blockColor=blockColorOf(marked,st,colorModeOf(rest,st))
    // Spaltenabschnitt: "[!col]" beginnt den Abschnitt; die Steuercodes davor sind schon gelesen.
    const column=columnMarkOf(lines[i].text,st.ext.columns)
    if(column?.kind==='start'){const {node,next}=parseColumns(lines,i,column.rule,st,column.width,column.forced);out.push(node);i=next;continue}
    if(!rest.trim()){
      // Zeile nur mit Farbe: sie wird selbst gefärbt und die Einzelfarbe gilt für den folgenden Absatz.
      // Eine Zeile nur mit Markierungen ist leer: wie eine Leerzeile gerendert.
      out.push({kind:'blank',span:{start:lines[i].start,end:lines[i].start+lines[i].text.length},colored:blockColor??st.persistent})
      // Die Einzelfarbe gilt nur für diese Zeile und darf nicht in den nächsten Absatz übergehen.
      st.active=null
      // Eine Ausrichtung ohne "+" gilt nur für diese Zeile, nicht für die folgenden Zeilen oder Absätze.
      i++;continue
    }
    // Eigene Markierung, sonst die Dauerausrichtung. Die Dauerausrichtung wirkt nicht auf Callout-Köpfe; dort zählt nur die eigene Ausrichtung.
    const headAlign=marked.align
    const align=headAlign||st.alignPersistent
    const trimmedOffset=rest.length-rest.trimStart().length
    const trimmed=rest.trimStart()
    const restSrc=marked.src

    const header=calloutHeader(trimmed,st)
    if(header){
      const start=i
      const {children,next,environment}=parseCalloutBody(lines,i,st)
      const titleSrc=sub(restSrc,trimmedOffset+header.titleIndex,trimmedOffset+header.titleIndex+header.title.length)
      const titleText:Inline[]=header.title?parseInline(titleSrc,0,titleSrc.text.length,st):[{kind:'text',text:'',span:spanOf(restSrc,0,0)}]
      out.push({kind:'callout',span:blockSpan(start,next),type:header.type,icon:header.icon,shadow:header.shadow,marker:header.marker,title:titleText,titleAlign:headAlign,indent:keepsIndent(st)?rest.slice(0,trimmedOffset):'',color:blockColor,titleColor:header.color,frame:st.persistent,environment,children})
      i=next
      continue
    }

    const math=displayMathAt(lines,i,rest)
    if(math){out.push({kind:'math',span:blockSpan(i,math.next),tex:math.tex,color:blockColor});i=math.next;continue}

    const fence=/^\s*(`{3,}|~{3,})(.*)$/.exec(rest)
    if(fence){
      const start=i
      const token=fence[1],info=fence[2].trim(),state=/^([+-])\s*(.*)$/.exec(info)
      const marker=(state?state[1]:'') as ''|'+'|'-',language=((state?state[2]:info).split(/\s+/)[0]||'').toLowerCase()
      const closing=new RegExp(`^\\s*${token[0]}{${token.length},}\\s*$`)
      const body:string[]=[]
      i++
      while(i<lines.length&&!closing.test(lines[i].text))body.push(lines[i++].text)
      const closedFence=i<lines.length
      i++
      out.push({kind:'code',span:blockSpan(start,Math.min(i,lines.length)),language,marker,source:body.join('\n'),color:blockColor&&!blockColor.persistent?blockColor:null,band:st.persistent,closed:closedFence})
      continue
    }

    const heading=(st.ext.headingTabs?HEADING_LINE_TABS:HEADING_LINE).exec(rest)
    if(heading){
      const hashEnd=rest.indexOf(heading[1])+heading[1].length
      const contentStart=heading[2]?rest.indexOf(heading[2],hashEnd):rest.length
      // Führende Tabs nach der Markierung sind Einzug, kein Titeltext.
      const tabs=/^\t*/.exec(heading[2])![0].length
      const contentSrc=sub(restSrc,contentStart+tabs,contentStart+heading[2].length)
      out.push({kind:'heading',span:blockSpan(i,i+1),level:heading[1].length,align,color:blockColor,tabs,text:parseInline(contentSrc,0,contentSrc.text.length,st)})
      i++
      continue
    }

    const rule=RULE_LINE.exec(rest)
    if(rule){
      const style=ruleStyle(rule[1],st)
      if(style!=='hidden')out.push({kind:'rule',span:blockSpan(i,i+1),style,color:blockColor})
      i++
      continue
    }

    if(tableStartsAt(lines,i,st)){
      const start=i,columns=tableCells(lines[i+1]).map(cell=>delimiterAlign(cell.text))
      // Die Dauerfarbe einer Zelle wirkt in Lesereihenfolge (Kopf, dann Zeilen) bis zur nächsten Dauerfarbe oder Zurücksetzung.
      const carried:{persistent:ColorSpec|null}={persistent:null}
      const headCells=tableCells(lines[i]).map(cell=>cellContent(cell,st,carried)),head=headCells.map(cell=>cell.inline)
      i+=2
      const rows:Inline[][][]=[],rowColors:Array<Array<ColorSpec|null>>=[]
      while(i<lines.length&&TABLE_ROW.test(lines[i].text)){const cells=tableCells(lines[i]).map(cell=>cellContent(cell,st,carried));rows.push(cells.map(cell=>cell.inline));rowColors.push(cells.map(cell=>cell.color));i++}
      out.push({kind:'table',span:blockSpan(start,i),indent:keepsIndent(st)?/^[ \t]*/.exec(rest)![0]:'',align,columns:head.map((_,k)=>columns[k]??''),head,rows:rows.map(row=>head.map((_,k)=>row[k]??[])),color:blockColor,band:st.persistent,cellColors:[headCells.map(cell=>cell.color),...rowColors.map(row=>head.map((_,k)=>row[k]??null))]})
      // Die Einzelfarbe der Tabelle endet mit der Tabelle und gilt nicht für den folgenden Absatz.
      st.active=null
      continue
    }

    if(QUOTE_LINE.test(rest)){
      const start=i
      // Die erste Zeile wird ab ihrem Rest (ohne Markierungen) entschachtelt.
      const firstStripped=rest.replace(/^\s*>(?!=)[ \t]?/,'')
      const group:Piece[]=[{text:firstStripped,start:marked.src.at[rest.length-firstStripped.length]??lines[i].start,quoted:true}]
      i++
      while(i<lines.length&&QUOTE_LINE.test(lines[i].text)){
        const stripped=lines[i].text.replace(/^\s*>(?!=)[ \t]?/,'')
        group.push({text:stripped,start:lines[i].start+(lines[i].text.length-stripped.length),quoted:true})
        i++
      }
      const children=parseBlocks(group,st)
      out.push({kind:'quote',span:blockSpan(start,i),align,color:blockColor,children})
      continue
    }

    if(isListItem(rest)){
      const start=i
      const group:Piece[]=[lines[i++]]
      // Eine eingerückte Zeile gehört nur dann zur Liste, wenn sie tiefer eingerückt ist als der erste Eintrag; sonst beginnt ein neuer Absatz.
      const base=indentColumns(/^[ \t]*/.exec(lines[start].text)![0])
      const continues=(line:Piece)=>/^[ \t]+\S/.test(line.text)&&indentColumns(/^[ \t]*/.exec(line.text)![0])>base
      while(i<lines.length){
        const line=lines[i]
        if(!line.text.trim()){
          // Only a completely empty line continues a list; a line with spaces or tabs ends it.
          if(line.text)break
          let next=i+1
          while(next<lines.length&&!lines[next].text)next++
          // Die Leerzeilen gehören zur Liste, damit der Eintrag einen neuen Absatz vom Fließtext trennen kann.
          if(next<lines.length&&(isListLine(lines[next],st)||continues(lines[next]))){group.push(...lines.slice(i,next));i=next;continue}
          break
        }
        if(isListLine(line,st)||continues(line)){group.push(line);i++;continue}
        break
      }
      out.push({kind:'list',span:blockSpan(start,i),items:parseListGroup(group,st)})
      continue
    }

    const start=i
    const paragraph:Piece[]=[{text:trimmed,start:restSrc.at[trimmedOffset]??lines[i].start}]
    i++
    // Ein Absatz mit eigener Einzelfarbe besteht nur aus dieser Zeile; Folgezeilen erben die Farbe nicht.
    const ownColor=Boolean(marked.color)&&marked.color!=='reset'
    // Eine Zeile mit eigener Ausrichtung ohne "+" ([!a:right]) gilt nur für sich; Folgezeilen beginnen einen neuen Absatz. Mit "+" erben sie die Dauerausrichtung.
    const ownAlign=Boolean(marked.align)&&marked.alignPersistent===null
    while(!ownColor&&!ownAlign&&i<lines.length&&lines[i].text.trim()&&!startsBlock(lines[i],st)&&!tableStartsAt(lines,i,st))paragraph.push(lines[i++])
    const joined=joinPieces(paragraph)
    // Die Einzelfarbe endet mit ihrem Absatz und darf nicht in den nächsten übergehen.
    st.active=null
    // Die Einrückung (Tabs und Leerzeichen) bleibt erhalten, damit der Absatz wie im Editor eingerückt erscheint.
    out.push({kind:'paragraph',span:blockSpan(start,i),align,indent:keepsIndent(st)?/^[ \t]*/.exec(rest)![0]:'',color:blockColor,text:parseInline(joined,0,joined.text.length,st)})
  }
  return out
}

const isListLine=(line:Piece,st:State)=>isListItem(readMarkers(line,st).rest)
// Eine Tabelle beginnt mit einer "|"-Zeile, auf die direkt eine Trennzeile folgt; Leerzeichen davor zählen nicht als Startzeichen.
const tableStartsAt=(lines:Piece[],i:number,st:State)=>i+2<lines.length&&TABLE_ROW.test(readMarkers(lines[i],st).rest)&&isTableDelimiterFor(lines[i+1].text)&&TABLE_ROW.test(lines[i+2].text)

// Fußnoten-Folgezeile: der Tab der Einrückung wird entfernt, damit verschachtelte Blöcke erkannt werden.
const footnoteLine=(line:Piece):Piece=>/^\t/.test(line.text)?dedentPiece(line,4):line

// Callout-Körper: alle folgenden Zeilen, die mit ">" beginnen. Das ">" gehört zu diesem Callout und wird abgezogen;
// verschachtelte Callouts sehen darin ihr eigenes ">". Die erste Zeile ohne ">" beendet den Callout.
function parseCalloutBody(lines:Piece[],header:number,st:State):{children:Block[];next:number;environment:ColorSpec|null}{
  const body:Piece[]=[]
  let j=header+1
  while(j<lines.length){
    const prefix=/^[ \t]*>(?!=)[ \t]?/.exec(lines[j].text)
    if(!prefix)break
    body.push({text:lines[j].text.slice(prefix[0].length),start:lines[j].start+prefix[0].length})
    j++
  }
  // Im Callout gilt nicht die äußere Farbe, sondern der Callout-Standard bzw. die Farbe hinter dem Callout-Marker.
  const outer=st.persistent,outerActive=st.active,outerAlign=st.alignPersistent
  st.persistent=null
  st.active=null
  st.alignPersistent=''
  const children=parseBlocks(body,st)
  // Umgebung des Callouts: die Dauerfarbe, die im Körper gesetzt wird ([!C+] in einer Körperzeile). Sie füllt die Fläche außerhalb der inneren Blöcke.
  const environment=st.persistent
  st.persistent=outer
  st.active=outerActive
  st.alignPersistent=outerAlign
  return {children,next:j,environment}
}

// Hat die Markierungszeile außer der Markierung Text: davor (afterText, von splitColumnEnds gesetzt) oder dahinter (Inline-Rest in der nächsten Zeile).
// Ohne Text steht die Markierung allein in ihrer Zeile; dann bekommt sie eine eigene Leerzeile.
const markLineHasText=(mark:Piece,next:Piece|undefined)=>mark.afterText===true||next?.inline===true

// Spaltenabschnitt ab Zeile start: "[!colbreak]" beginnt die nächste Spalte, "[!colend]" schließt den Abschnitt.
// Verschachtelte Abschnitte bleiben in ihrer Spalte. Fehlt "[!colend]", reicht der Abschnitt bis zum Ende der Zeilenfolge.
// Code-Blöcke und Display-Formeln werden nicht nach Markierungen durchsucht. Jeder Umbruch ist eine Spalte mehr.
function parseColumns(lines:Piece[],start:number,rule:boolean,st:State,startWidth?:ColumnWidth,forced?:boolean):{node:Block;next:number}{
  const segments:Piece[][]=[[]],widths:Array<ColumnWidth|null>=[startWidth??null],rules:boolean[]=[rule],marks:Array<{start:number;kind:'start'|'break'|'end';text?:boolean}>=[{start:lines[start].start,kind:'start',text:lines[start+1]?.inline===true}]
  let depth=0,fence:string|null=null,math=false,closed=false,j=start+1
  for(;j<lines.length;j++){
    const text=lines[j].text
    if(!fence&&!math){
      const mark=columnMarkOf(text,st.ext.columns)
      // "> [!colend]" in einer verschachtelten Zitatzeile: das ">" bleibt als leere Zeile im Abschnitt, die Markierung schließt ihn.
      const quoteAt=depth===0?columnEndAfterQuoteAt(text,st.ext.columns):-1
      if(quoteAt>=0){segments[segments.length-1].push({...lines[j],text:text.slice(0,quoteAt).trimEnd()});marks.push({start:lines[j].start,kind:'end',text:false});closed=true;break}
      if(mark?.kind==='end'&&depth===0){marks.push({start:lines[j].start,kind:'end',text:markLineHasText(lines[j],lines[j+1])});closed=true;break}
      if(mark?.kind==='break'&&depth===0){marks.push({start:lines[j].start,kind:'break',text:markLineHasText(lines[j],lines[j+1])});segments.push([]);widths.push(mark.width??null);rules.push(mark.rule);continue}
      if(mark?.kind==='start')depth++
      else if(mark?.kind==='end')depth--
    }
    if(fence){if(new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`).test(text))fence=null}
    else if(math){if(text.trim()==='$$')math=false}
    else{
      const open=/^\s*(`{3,}|~{3,})/.exec(text)
      if(open)fence=open[1]
      else if(text.trim()==='$$')math=true
    }
    segments[segments.length-1].push(lines[j])
  }
  const next=closed?j+1:j
  const columns=segments.map(segment=>parseBlocks(segment,st))
  const shares=widths.some(width=>width!==null)?widths:undefined
  return {node:{kind:'columns',span:{start:lines[start].start,end:lines[next-1].start+lines[next-1].text.length},rules,...(shares?{widths:shares}:{}),...(forced?{forced}:{}),columns,marks},next}
}

// Listen: Einträge werden nach Einrückung verschachtelt.
// Fortsetzungszeilen gehören zum tiefsten Eintrag, dessen Einrückung sie übertrifft. Eine Zeile ohne Leerzeile davor
// bleibt Fließtext des Eintrags; Leerzeile, Blockstart oder eine Unterliste davor machen den Rest zu Blöcken.
type ItemPart={kind:'blocks';pieces:Piece[]}|{kind:'list';nodes:ItemNode[]}
type ItemNode={item:ListItem;indent:number;content:number;text:Piece[];parts:ItemPart[];blockMode:boolean}

function parseListGroup(lines:Piece[],st:State):ListItem[]{
  const roots:ItemNode[]=[],stack:ItemNode[]=[]
  // blankAt: Position der ersten Leerzeile vor der nächsten Zeile mit Inhalt, sonst null.
  let blankAt:number|null=null
  for(const [index,line] of lines.entries()){
    const marked=readMarkers(line,st)
    const match=/^([ \t]*)([-+*]|\d+[.)])(?:[ \t]+|$)(.*)$/.exec(marked.rest)
    if(!match){
      if(!line.text.trim()){blankAt??=line.start;continue}
      const indent=indentColumns(/^[ \t]*/.exec(line.text)![0])
      while(stack.length>1&&stack[stack.length-1].indent>=indent)stack.pop()
      const owner=stack[stack.length-1]
      if(!owner)continue
      const dedented=dedentPiece(line,owner.content)
      if(blankAt!==null||owner.blockMode||owner.parts.length||startsBlock(dedented,st)||tableStartsAt(lines,index,st)){
        owner.blockMode=true
        const last=owner.parts[owner.parts.length-1]
        const part:Extract<ItemPart,{kind:'blocks'}>=last?.kind==='blocks'?last:{kind:'blocks',pieces:[]}
        if(part!==last)owner.parts.push(part)
        if(blankAt!==null)part.pieces.push({text:'',start:blankAt})
        part.pieces.push(dedented)
      }else{
        owner.text.push({text:line.text.trim(),start:line.start+(line.text.length-line.text.trimStart().length)})
      }
      blankAt=null
      continue
    }
    blankAt=null
    const color=blockColorOf(marked,st,'block')
    applyAlignPersistent(marked,st)
    const indent=indentColumns(match[1])
    let body=match[3],check:TaskState|null=null
    const bodyIndex=match[0].length-match[3].length
    let bodyStart=marked.src.at[bodyIndex]??line.start+line.text.length
    const task=new RegExp(String.raw`^${TASK_BOX_SOURCE}(?:[ \t]+(.*))?$`).exec(body)
    if(task){
      check=normalizeTaskState(task[1])
      const remainder=task[2]||''
      bodyStart=marked.src.at[bodyIndex+body.length-remainder.length]??bodyStart
      body=remainder
    }
    const item:ListItem={span:{start:line.start,end:line.start+line.text.length},ordered:/^\d/.test(match[2]),delimiter:match[2].endsWith(')')?')':'.',start:parseInt(match[2],10)||1,number:0,check,align:marked.align||st.alignPersistent,color,indent:'',text:[],blocks:[]}
    const node:ItemNode={item,indent,content:indentColumns(match[0].slice(0,bodyIndex)),text:[{text:body,start:bodyStart}],parts:[],blockMode:false}
    while(stack.length&&stack[stack.length-1].indent>=indent)stack.pop()
    const parent=stack[stack.length-1]
    if(!parent){
      item.indent=keepsIndent(st)?match[1]:''
      roots.push(node)
    }
    else{
      const last=parent.parts[parent.parts.length-1]
      if(last?.kind==='list')last.nodes.push(node)
      else parent.parts.push({kind:'list',nodes:[node]})
    }
    stack.push(node)
  }
  // Nummern je Lauf gleichartiger Einträge; danach Text und Blöcke wie im Dokument aufbauen.
  const listOf=(nodes:ItemNode[]):ListItem[]=>{
    let k=0
    while(k<nodes.length){
      const ordered=nodes[k].item.ordered,run:ItemNode[]=[]
      while(k<nodes.length&&nodes[k].item.ordered===ordered)run.push(nodes[k++])
      run.forEach((node,index)=>{node.item.number=run[0].item.start+index})
    }
    return nodes.map(node=>{
      const {item}=node
      const joined=joinPieces(node.text)
      item.text=parseInline(joined,0,joined.text.length,st)
      st.inList++
      item.blocks=node.parts.flatMap(part=>part.kind==='blocks'?parseBlocks(part.pieces,st):[listBlock(part.nodes)])
      st.inList--
      return item
    })
  }
  const listBlock=(nodes:ItemNode[]):Block=>({kind:'list',span:{start:nodes[0].item.span.start,end:nodes[nodes.length-1].item.span.end},items:listOf(nodes)})
  return listOf(roots)
}

// Entfernt die Einrückung bis zur Inhaltsspalte des Eintrags; darüber hinausgehende Einrückung bleibt dem Inhalt erhalten.
function dedentPiece(line:Piece,columns:number):Piece{
  const lead=/^[ \t]*/.exec(line.text)![0]
  let width=0,count=0
  while(count<lead.length&&width<columns){width=lead[count]==='\t'?width+(4-width%4):width+1;count++}
  return {text:line.text.slice(count),start:line.start+count}
}

function indentColumns(value:string){
  let columns=0
  for(const character of value){
    if(character==='\t')columns+=4-columns%4
    else columns++
  }
  return columns
}

/** Schließendes Zeichen für Hoch-/Tiefstellung (`^x^`, `~x~`): der Inhalt darf keine Leerzeichen enthalten, und `~` darf nicht Teil von `~~` sein. */
function findSuperSubClose(text:string,marker:string,from:number,to:number,isEscaped:(k:number)=>boolean){
  for(let p=from;p<to;p++){
    if(/\s/.test(text[p]))return -1
    if(text[p]===marker&&!isEscaped(p))return p===from||(marker==='~'&&text[p+1]==='~')?-1:p
  }
  return -1
}
// Satzzeichen, die ein Backslash maskieren kann (wie in CommonMark).
const ESCAPABLE=/[!-\/:-@\[-`{-~]/
/** Backslashes maskierter Zeichen in [from,to); Code-Spans bleiben unverändert, Backslashes darin maskieren nichts. */
export function escapedPositions(text:string,from=0,to=text.length):number[]{
  const out:number[]=[]
  for(let i=from;i<to;){
    if(text[i]==='`'){const end=text.indexOf('`',i+1);if(end>i+1&&end<to){i=end+1;continue}}
    if(text[i]==='\\'&&i+1<to&&ESCAPABLE.test(text[i+1])){out.push(i);i+=2;continue}
    i++
  }
  return out
}
// Zeichen, mit denen ein Inline-Konstrukt aus parseInline beginnen kann (Bild, Wiki-Link, Fußnote, Link, Farbe, Auszeichnung).
const INLINE_START=/^[!\[+*~^]$/
// Inline-Formatierung auf einem Abschnitt [from,to).
function parseInline(src:Source,from:number,to:number,st:State):Inline[]{
  const text=src.text
  const ch=(k:number)=>k<to?text[k]:''
  const escapes=new Set(escapedPositions(text,from,to))
  const isEscaped=(k:number)=>escapes.has(k-1)
  const closeAt=(marker:string,start:number)=>{let k=text.indexOf(marker,start);while(k>=0&&isEscaped(k))k=text.indexOf(marker,k+1);return k}
  const out:Inline[]=[]
  let plainStart=-1,i=from
  const flush=(upto:number)=>{if(plainStart>=0&&upto>plainStart){out.push({kind:'text',text:text.slice(plainStart,upto),span:spanOf(src,plainStart,upto)})}plainStart=-1}
  const mark=()=>{if(plainStart<0)plainStart=i}
  while(i<to){
    // Maskiertes Zeichen wird als Text übernommen; der Backslash erscheint nicht.
    if(escapes.has(i)){flush(i);out.push({kind:'text',text:text[i+1],span:spanOf(src,i,i+2)});i+=2;continue}
    if(text[i]==='`'){
      const end=text.indexOf('`',i+1)
      if(end>i+1&&end<to){flush(i);out.push({kind:'code',text:text.slice(i+1,end),span:spanOf(src,i,end+1)});i=end+1;continue}
    }
    // Den Rest ab i kopieren nur, wenn ein Zeichen ein Inline-Konstrukt beginnen kann; sonst wäre die Schleife quadratisch.
    const rest=INLINE_START.test(text[i])?text.slice(i,to):''
    let m:RegExpExecArray|null
    let link:ReturnType<typeof linkAt>=null
    if(text[i]==='!'&&ch(i+1)==='['&&(link=linkAt(text,i+1,to,isEscaped))){flush(i);const image=imageParts(text.slice(link.labelStart,link.labelEnd),link.href,st);out.push({kind:'image',...image,span:spanOf(src,i,link.end)});i=link.end;continue}
    if((m=/^\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/.exec(rest))){flush(i);out.push({kind:'wiki',text:m[2]||m[1],target:m[1],span:spanOf(src,i,i+m[0].length)});i+=m[0].length;continue}
    // Fußnotenverweis "[^1]" wird als hochgestellte Kennung "1)" dargestellt.
    if((m=FOOTNOTE_REFERENCE.exec(rest))){flush(i);out.push({kind:'format',tag:'sup',children:[{kind:'text',text:footnoteLabelText(m[1]),span:spanOf(src,i,i+m[0].length)}],span:spanOf(src,i,i+m[0].length)});i+=m[0].length;continue}
    // Inline-Formel "$…$": Die Dollarzeichen stehen direkt am Text; "5 $ und 10 $" bleibt Text.
    if(text[i]==='$'){const math=inlineMathAt(text,i,to,isEscaped);if(math){flush(i);out.push({kind:'math',tex:math.tex,span:spanOf(src,i,i+math.length)});i+=math.length;continue}}
    if(text[i]==='['&&(link=linkAt(text,i,to,isEscaped))&&link.labelEnd>link.labelStart){
      flush(i)
      out.push({kind:'link',href:link.href,children:parseInline(src,link.labelStart,link.labelEnd,st),span:spanOf(src,i,link.end)})
      i=link.end
      continue
    }
    if(st.ext.textColors&&(m=/^\+\+\(((?:[^()]|\([^()]*\))*)\)/.exec(rest))){
      const close=closeAt('++',i+m[0].length)
      if(close>=0&&close+2<=to){
        flush(i)
        const color=colorSpec(m[1],false,st.opt.isCssColor)
        out.push({kind:'color',color,children:parseInline(src,i+m[0].length,close,st),span:spanOf(src,i,close+2)})
        i=close+2
        continue
      }
    }
    let handled=false
    const pairs:Array<[string,'strong'|'del'|'sup'|'sub',boolean]>=[['**','strong',true],['~~','del',true],['^','sup',st.ext.superSub],['~','sub',st.ext.superSub]]
    for(const [marker,tag,enabled] of pairs){
      if(!enabled||!rest.startsWith(marker)||(marker==='~'&&ch(i+1)==='~'))continue
      const close=marker.length>1?closeAt(marker,i+marker.length):findSuperSubClose(text,marker,i+1,to,isEscaped)
      if(close>i+marker.length&&close+marker.length<=to){
        flush(i)
        out.push({kind:'format',tag,children:parseInline(src,i+marker.length,close,st),span:spanOf(src,i,close+marker.length)})
        i=close+marker.length
        handled=true
        break
      }
    }
    if(handled)continue
    if(text[i]==='*'&&ch(i+1)!=='*'){
      const close=closeAt('*',i+1)
      if(close>i+1&&close<to&&ch(close+1)!=='*'){
        flush(i)
        out.push({kind:'format',tag:'em',children:parseInline(src,i+1,close,st),span:spanOf(src,i,close+1)})
        i=close+1
        continue
      }
    }
    mark()
    i++
  }
  flush(to)
  return out
}

// Passende schließende "]" zu dem "[" an Position open; verschachtelte Klammern zählen mit, maskierte Zeichen nicht. -1, wenn keine passt.
function closingBracket(text:string,open:number,to:number,isEscaped:(k:number)=>boolean){
  let depth=0
  for(let k=open;k<to;k++){
    if(isEscaped(k))continue
    if(text[k]==='[')depth++
    else if(text[k]===']'&&--depth===0)return k
  }
  return -1
}
// Link "[Text](Ziel)" bzw. Bild-Rumpf "[alt](Ziel)" ab "[" an Position open; null, wenn keine vollständige Form vorliegt.
function linkAt(text:string,open:number,to:number,isEscaped:(k:number)=>boolean):{labelStart:number;labelEnd:number;href:string;end:number}|null{
  const close=closingBracket(text,open,to,isEscaped)
  if(close<0||text[close+1]!=='(')return null
  const end=text.indexOf(')',close+2)
  if(end<0||end>=to||end===close+2)return null
  return {labelStart:open+1,labelEnd:close,href:text.slice(close+2,end),end:end+1}
}

// Inline-Formel ab Position i: öffnendes "$" vor einem Nicht-Leerzeichen, schließendes nach einem Nicht-Leerzeichen und ohne folgende Ziffer.
function inlineMathAt(text:string,i:number,to:number,isEscaped:(k:number)=>boolean):{tex:string;length:number}|null{
  if(text[i+1]===undefined||text[i+1]==='$'||/\s/.test(text[i+1])||isEscaped(i))return null
  for(let k=i+1;k<to;k++){
    if(text[k]==='\n')return null
    if(text[k]==='$'&&!isEscaped(k)&&!/\s/.test(text[k-1])&&!/\d/.test(text[k+1]??'')){
      const tex=text.slice(i+1,k)
      return tex.trim()?{tex,length:k+1-i}:null
    }
  }
  return null
}

// Alle Inline-Formeln einer Zeile für die Canvas-Ansicht; Inhalt von Backticks bleibt Code, maskierte "\$" sind keine Formeln.
export function inlineMathSpans(line:string):Array<{start:number;end:number;tex:string}>{
  const spans:Array<{start:number;end:number;tex:string}>=[]
  const escapes=new Set(escapedPositions(line))
  const isEscaped=(k:number)=>escapes.has(k-1)
  for(let i=0;i<line.length;){
    if(escapes.has(i)){i+=2;continue}
    if(line[i]==='`'){const close=line.indexOf('`',i+1);if(close>i+1){i=close+1;continue}}
    if(line[i]==='$'){const math=inlineMathAt(line,i,line.length,isEscaped);if(math){spans.push({start:i,end:i+math.length,tex:math.tex});i+=math.length;continue}}
    i++
  }
  return spans
}

// Display-Formel "$$ … $$": einzeilig oder mehrzeilig zwischen zwei "$$"-Zeilen; ohne schließende Zeile bleibt es Text.
function displayMathAt(lines:Piece[],i:number,rest:string):{tex:string;next:number}|null{
  const text=rest.trim()
  if(!text.startsWith('$$'))return null
  const single=/^\$\$(.+?)\$\$$/.exec(text)
  if(single)return single[1].trim()?{tex:single[1].trim(),next:i+1}:null
  if(text!=='$$')return null
  for(let j=i+1;j<lines.length;j++){
    if(lines[j].text.trim()==='$$')return {tex:lines.slice(i+1,j).map(line=>line.text).join('\n').trim(),next:j+1}
  }
  return null
}

function imageParts(alt:string,rawTarget:string,st:State){
  let target=rawTarget.trim(),align=''
  const alignMatch=/\|(left|center|right)$/i.exec(target)
  if(alignMatch){
    if(st.ext.alignment)align=alignMatch[1].toLowerCase()
    target=target.slice(0,alignMatch.index).trim()
  }
  let label=alt,width=0,height=0
  const sizeMatch=/^(.*)\|(\d+)(?:x(\d+))?$/.exec(alt)
  if(sizeMatch){
    label=sizeMatch[1]
    if(st.ext.imageExtras){width=Number(sizeMatch[2]);height=Number(sizeMatch[3]||0)}
  }
  return {alt:label,target,align,width,height}
}

// Baut den Blockbaum einer Notiz. Die Startfarbe und die Schalter bestimmen Farben, Callouts und Leerzeilen.
export function parseNote(markdown:string,opt:ParseOptions):Block[]{
  const lines=markdown.replace(/\r\n?/g,'\n').split('\n')
  let at=0
  const pieces:Piece[]=lines.map(text=>{const piece={text,start:at};at+=text.length+1;return piece})
  const st:State={opt,ext:opt.extended,persistent:null,active:null,alignPersistent:'',inList:0}
  return parseBlocks(pieces,st)
}
