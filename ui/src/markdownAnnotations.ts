// Gemeinsame Helfer für Präfixe, Farben und Callout-Köpfe; Editor und Zeichenvorbereitung nutzen dieselben Regeln.
export type ColorPrefix={foreground:string;background:string;invalid:boolean;present:boolean;persistent:boolean}
export type CalloutHeader={type:string;icon:string;shadow:boolean;marker:''|'+'|'-';title:string;titleStart:number;titleEnd:number;color:ColorPrefix|null;colorStart:number;colorEnd:number}
export const CALLOUT_COLORS:Record<string,{accent:string;icon:string}>={tile:{accent:'#718096',icon:''},note:{accent:'#718096',icon:'✎'},abstract:{accent:'#35a4d6',icon:'▤'},summary:{accent:'#35a4d6',icon:'▤'},tldr:{accent:'#35a4d6',icon:'▤'},info:{accent:'#35a4d6',icon:'ⓘ'},todo:{accent:'#35a4d6',icon:'☐'},tip:{accent:'#39a86b',icon:'✦'},hint:{accent:'#39a86b',icon:'✦'},important:{accent:'#39a86b',icon:'✦'},success:{accent:'#39a86b',icon:'✓'},check:{accent:'#39a86b',icon:'✓'},done:{accent:'#39a86b',icon:'✓'},question:{accent:'#d8a72e',icon:'?'},help:{accent:'#d8a72e',icon:'?'},faq:{accent:'#d8a72e',icon:'?'},warning:{accent:'#e28b2f',icon:'⚠'},caution:{accent:'#e28b2f',icon:'⚠'},attention:{accent:'#e28b2f',icon:'⚠'},failure:{accent:'#d94b54',icon:'×'},fail:{accent:'#d94b54',icon:'×'},missing:{accent:'#d94b54',icon:'×'},danger:{accent:'#d94b54',icon:'⚠'},error:{accent:'#d94b54',icon:'⚠'},bug:{accent:'#d94b54',icon:'⚑'},example:{accent:'#9b6dd1',icon:'❖'},quote:{accent:'#718096',icon:'❞'},cite:{accent:'#718096',icon:'❞'}}
export function validCssColor(value:string){return isCssColorValue(value)}
function parseColorControl(raw:string,enabled:boolean):{length:number;color:ColorPrefix|null}{const mark=enabled?readColorMark(raw,validCssColor):null;if(!mark)return {length:0,color:null};return {length:mark.length,color:{...mark.color,present:true}}}
export function parseAlignmentPrefix(raw:string,enabled:boolean,colorEnabled=false):{length:number;start:number;text:string;align:'left'|'right'|'center'|'block';color:ColorPrefix|null;resetColor:boolean}{const quotePrefix=raw.match(/^[ 	]{0,3}(?:>(?:[ 	]*>)*)[ 	]?/)?.[0]||'',start=quotePrefix.length;if(!enabled&&!colorEnabled)return {length:0,start:0,text:raw,align:'left',color:null,resetColor:false};const marks=readLeadingMarks(raw.slice(start),{alignment:enabled,textColors:colorEnabled},validCssColor),length=marks.length,color=marks.color&&marks.color!=='reset'?{...marks.color,present:true}:null;return {length,start,text:raw.slice(0,start)+raw.slice(start+length),align:marks.align||'left',color,resetColor:marks.color==='reset'}}
export function parseQuotePrefix(raw:string){const match=raw.match(/^([ \t]{0,3})(>(?:[ \t]*>)*)[ \t]?/);return match&&raw[match[1].length+match[2].length]!=='='?match:null}
function indentationColumns(value:string){let columns=0;for(const character of value){if(character==='\t')columns+=4-columns%4;else if(character===' ')columns++}return columns}
// Codeblock-Zeile, auch innerhalb von Zitaten und Hinweisboxen ("> ```-"); sonst bekämen diese Blöcke weder Faltung noch Pfeil.
export const FENCE_LINE=/^(?:[ \t]*>)*[ \t]{0,3}(`{3,}|~{3,})(.*)$/
// Zeile ohne Ausrichtungs- und Farbmarker davor ("[!C:gelb:blau]```- ts"), wie der Parser sie sieht; Zitatpräfix bleibt.
export function fenceText(raw:string){const prefix=parseAlignmentPrefix(raw,false,true);return raw.slice(0,prefix.start)+raw.slice(prefix.start+prefix.length)}
export function codeFenceInfo(raw:string){const fence=fenceText(raw).match(FENCE_LINE);if(!fence)return null;const info=fence[2].trim(),state=info.match(/^([+-])\s*(.*)$/),marker=(state?.[1]||'') as ''|'+'|'-',language=(state?state[2]:info).trim().split(/\s+/,1)[0]||'';return {token:fence[1],marker,language}}
// Callout-Kopf "> [!typ]+ Titel" (auch verschachtelt mit ">  >"); die Kennung endet vor einem Leerzeichen oder am Zeilenende.
const CALLOUT_HEADER_LINE=new RegExp(String.raw`^([ \t]*(?:>[ \t]?)+)${CALLOUT_HEAD_SOURCE}(?=[ \t]|$)(.*)$`,'i')
export function parseCalloutHeader(raw:string,alignmentEnabled=false,colorEnabled=false):CalloutHeader|null{const alignment=parseAlignmentPrefix(raw,alignmentEnabled,colorEnabled),line=alignment.text,match=CALLOUT_HEADER_LINE.exec(line);if(!match)return null;const type=match[2].toLowerCase();if(!Object.prototype.hasOwnProperty.call(CALLOUT_COLORS,type)||alignmentEnabled===false&&['left','right','center','block'].includes(type))return null;const rest0=match[6],separator=/^[ \t]/.test(rest0)?1:0,titleText=rest0.slice(separator),titleColor=parseColorControl(titleText,colorEnabled),rest=titleText.slice(titleColor.length),title=rest.trim(),identifierEnd=match[0].length-rest0.length,titleStart=alignment.length+identifierEnd+separator+titleColor.length+(rest.length-rest.trimStart().length);const colorStart=alignment.length+identifierEnd+separator;return {type,icon:match[3]??'',shadow:match[4]!==undefined,marker:(match[5]||'') as ''|'+'|'-',title,titleStart,titleEnd:titleStart+title.length,color:titleColor.color,colorStart,colorEnd:colorStart+titleColor.length}}
// Kopf einer Callout-Zeile, auch wenn davor eine Spaltenmarkierung steht ("[!col] >[!note] Titel", "> [!colbreak] >>[!note] Titel"). Die Positionen beziehen sich auf die ganze Zeile.
export function calloutHeaderAtLine(raw:string,alignmentEnabled=false,colorEnabled=false,columnsEnabled=true):CalloutHeader|null{
  const direct=parseCalloutHeader(raw,alignmentEnabled,colorEnabled)
  if(direct)return direct
  const mark=columnMarkInLine(raw,columnsEnabled)
  if(!mark||mark.rest==='')return null
  const head=parseCalloutHeader(raw.slice(mark.restStart),alignmentEnabled,colorEnabled)
  if(!head)return null
  const at=mark.restStart
  return {...head,titleStart:head.titleStart+at,titleEnd:head.titleEnd+at,colorStart:head.colorStart+at,colorEnd:head.colorEnd+at}
}
// Kachel: keine Farbe und kein Symbol. Der Rahmen wird aus der Schriftfarbe abgetönt: Titelfarbe, sonst die Textfarbe davor, sonst die Dauerfarbe davor; "" = Schriftfarbe des Themas.
export function tileInkOf(block:{titleColor:ColorSpec|null;color:ColorSpec|null;frame?:ColorSpec|null}):string{for(const color of [block.titleColor,block.color,block.frame??null])if(color&&color.foreground&&isCssColorValue(color.foreground))return color.foreground;return ''}
export function calloutStyle(type:string){return CALLOUT_COLORS[type]||{accent:'#718096',icon:'❖'}}

// ---------------------------------------------------------------------------
// Zeilen-Informationen für die Zeichenroutine, abgeleitet aus dem gemeinsamen Blockbaum.
import {parseNote, type Block, type ColorSpec, type ListItem} from './markdownBlocks'
import {CALLOUT_HEAD_SOURCE,TASK_BOX_SOURCE,type ColumnWidth,columnEndAtLineTail,columnMarkInLine,isCssColorValue,readColorMark,readLeadingMarks,taskIsChecked} from './markdownMarkers'
import {isMermaidLanguage} from './mermaidDiagram'

type CodeLineInfo={kind:'open'|'body'|'close';language:string;first:number;last:number;band:ColorSpec|null}
type CodeBlockInfo={first:number;last:number;language:string;marker:''|'+'|'-';closed:boolean;band:ColorSpec|null}
type CalloutLayerInfo={key:string;first:number;last:number;depth:number;indent:number;indentColumns:number;environment:ColorSpec|null;type:string;shadow:boolean;color:ColorPrefix|null;frameInk:string}
type FoldRangeInfo={key:string;kind:'callout'|'code'|'footnote';first:number;last:number;startOffset:number;endOffset:number;indentColumns?:number}
type ListLineInfo={prefixLength:number;indent:number;markerIndentLength:number;marker:string;task?:{offset:number;checked:boolean;syntaxLength:number}}
type QuoteLineInfo={prefixLength:number;indent:number;depth:number}
type FootnoteInfo={first:number;last:number;label:string;color:ColorSpec|null}
// Formel ($$) oder Mermaid-Diagramm: beide werden als Bild über alle Zeilen ihres Blocks gezeichnet.
type MathLineInfo={first:number;last:number;tex:string;color:ColorSpec|null;mermaid?:boolean;language?:string;band?:ColorSpec|null}
type TableLineInfo={first:number;last:number;block:Extract<Block,{kind:'table'}>}
// marks: Zeile der Markierung je Spalte (Spalte 0: "[!col]", danach "[!colbreak]"); Spalten ohne Markierung fehlen am Ende.
// rules: je Spalte true bei "|" an ihrer Markierung; dann zeichnet der Editor an der rechten Kante dieser Spalte eine Linie.
// widths: Breite je Spalte aus "[!col:W]" bzw. "[!colbreak:W]" (Pixel oder %); null ohne Angabe.
// forced: bei "[!col:!…]" immer nebeneinander, nie untereinander.
export type ColumnRegionInfo={first:number;last:number;rules:boolean[];widths?:Array<ColumnWidth|null>;forced?:boolean;segments:Array<{first:number;last:number}>;marks:number[]}
type LineModel={
  rawLines:string[];offsets:number[]
  footnotes:FootnoteInfo[]
  codeLines:Array<CodeLineInfo|undefined>;codeBlocks:CodeBlockInfo[]
  calloutsByLine:CalloutLayerInfo[][]
  foldRanges:FoldRangeInfo[]
  listLines:Array<ListLineInfo|undefined>
  quoteLines:Array<QuoteLineInfo|undefined>
  paragraphColors:Array<ColorSpec|null>
  // Ausrichtung je Zeile wie im Parser (eigene Markierung oder Dauerausrichtung); undefined heißt: keine Ausrichtung aus dem Baum.
  paragraphAligns:Array<ParagraphAlignName|undefined>
  calloutOuterColors:Array<ColorSpec|null>
  mathLines:Array<MathLineInfo|undefined>
  tableLines:Array<TableLineInfo|undefined>
  // Zeilen innerhalb eines Listeneintrags: deren Einrückung ist Struktur und bleibt auch ohne Option "Einrückung übernehmen" erhalten.
  listSpanLines:boolean[]
  // Spaltenmarkierungen je Zeile (Start, Umbruch, Ende) aus dem Parser; undefined heißt: keine Spaltenmarkierung.
  columnMarks:Array<'start'|'break'|'end'|undefined>
  // Spaltenabschnitte nebeneinander (Viewer): je Startzeile Bereich und Zeilen jeder Spalte; nur Abschnitte im Dokument und in Spalten, nicht in Zitaten, Callouts oder Listen.
  columnRegions:Array<ColumnRegionInfo|undefined>
}

// Das Ergebnis hängt nur von Text und Optionen ab. Caret- und Auswahlwechsel zeichnen denselben Text neu,
// deshalb merken wir uns die letzten Modelle; ohne Cache würde jeder Tastendruck die ganze Notiz neu parsen.
const ANNOTATE_CACHE_LIMIT=4
const annotateCache=new Map<string,{optionKey:string;model:LineModel}>()
export function annotateSource(source:string,opt:{extended:import('./MarkdownCanvasEditor').ExtendedMarkdownOptions;ruleStyles:{equals:import('./MarkdownCanvasEditor').RuleStyle;hyphens:import('./MarkdownCanvasEditor').RuleStyle;asterisks:import('./MarkdownCanvasEditor').RuleStyle}}):LineModel{
  const optionKey=JSON.stringify([opt.extended,opt.ruleStyles])
  const cached=annotateCache.get(source)
  if(cached&&cached.optionKey===optionKey)return cached.model
  const model=annotateSourceUncached(source,opt)
  annotateCache.delete(source)
  annotateCache.set(source,{optionKey,model})
  if(annotateCache.size>ANNOTATE_CACHE_LIMIT)annotateCache.delete(annotateCache.keys().next().value as string)
  return model
}
function annotateSourceUncached(source:string,opt:{extended:import('./MarkdownCanvasEditor').ExtendedMarkdownOptions;ruleStyles:{equals:import('./MarkdownCanvasEditor').RuleStyle;hyphens:import('./MarkdownCanvasEditor').RuleStyle;asterisks:import('./MarkdownCanvasEditor').RuleStyle}}):LineModel{
  const rawLines=source.split('\n')
  const offsets:number[]=[];let at=0
  for(const line of rawLines){offsets.push(at);at+=line.length+1}
  const lineOf=(offset:number)=>{
    let low=0,high=offsets.length-1
    while(low<high){const mid=(low+high+1)>>1;if(offsets[mid]<=offset)low=mid;else high=mid-1}
    return low
  }
  const blocks=parseNote(source,{extended:opt.extended,ruleStyles:opt.ruleStyles,isCssColor:validCssColor})

  // Codeblöcke (geschlossen oder bis zum Dokumentende offen); ein einzelner offener Fence zählt nicht.
  const codeBlocks:CodeBlockInfo[]=[]
  // Mermaid-Blöcke zeichnen kein Codeblock, klappen aber wie einer (Schlüssel und +/- wie bei Code).
  const mermaidBlocks:CodeBlockInfo[]=[]
  const calloutNodes:Array<{first:number;last:number;depth:number;environment:ColorSpec|null;type:string;shadow:boolean;color:ColorPrefix|null;frameInk:string}>=[]
  // Alle Zeilen eines Callouts außer seiner Blockzeilen: Kopf und Körper, deren ">" ausgeblendet wird.
  const calloutLinesSet=new Set<number>()
  const colors:Array<ColorSpec|null|undefined>=Array(rawLines.length).fill(undefined)
  const aligns:Array<ParagraphAlignName|undefined>=Array(rawLines.length).fill(undefined)
  const outer:Array<ColorSpec|null|undefined>=Array(rawLines.length).fill(undefined)
  const mathLines:Array<MathLineInfo|undefined>=Array(rawLines.length).fill(undefined)
  const tableLines:Array<TableLineInfo|undefined>=Array(rawLines.length).fill(undefined)
  const quoteLinesSet=new Set<number>()
  const listSpanLines:boolean[]=Array(rawLines.length).fill(false)
  const columnMarks:Array<'start'|'break'|'end'|undefined>=Array(rawLines.length).fill(undefined)
  const columnRegions:Array<ColumnRegionInfo|undefined>=Array(rawLines.length).fill(undefined)
  // Zeilenbereiche eines Spaltenabschnitts: Spalte k liegt zwischen der k-ten Markierung und der nächsten; fehlende Spalten sind leer.
  const columnRegionOf=(block:Extract<Block,{kind:'columns'}>):ColumnRegionInfo=>{
    const opens=block.marks.filter(mark=>mark.kind!=='end').map(mark=>lineOf(mark.start))
    const end=block.marks.find(mark=>mark.kind==='end')
    const closeLine=end?lineOf(end.start):lineOf(Math.max(block.span.start,block.span.end))+1
    // Text nach einer Markierung ("[!col] Text", "[!colbreak] Text") ist die erste Zeile ihrer Spalte, daher gehört die Markierungszeile dann zur Spalte.
    const hasText=(k:number)=>Boolean(columnMarkInLine(rawLines[opens[k]])?.rest)
    // "[!colend]" hinter Text: die Endzeile ist noch Zeile der letzten Spalte.
    const endInline=end!==undefined&&columnEndAtLineTail(rawLines[closeLine])>=0
    const segments=block.columns.map((_,k)=>({first:k<opens.length?(hasText(k)?opens[k]:opens[k]+1):closeLine,last:k+1<opens.length?opens[k+1]-1:(endInline&&k===opens.length-1?closeLine:closeLine-1)}))
    return {first:opens[0],last:end?closeLine:closeLine-1,rules:block.rules,widths:block.widths,forced:block.forced,segments,marks:opens}
  }
  // Spaltenabschnitte auch in Containern (Callout, Zitat, Fußnote, Listeneintrag) suchen; sonst fehlt ihre Region und sie werden nicht als Spalten gezeichnet.
  const collectColumns=(list:Block[])=>{for(const block of list){
    if(block.kind==='columns'){const info=columnRegionOf(block);columnRegions[info.first]=info;for(const column of block.columns)collectColumns(column)}
    else if(block.kind==='callout'||block.kind==='quote'||block.kind==='footnote')collectColumns(block.children)
    else if(block.kind==='list')for(const item of block.items)collectColumns(item.blocks)
  }}
  collectColumns(blocks)
  const listItemLines=new Map<number,ListItem>()
  const footnotes:FootnoteInfo[]=[]

  const lastLine=rawLines.length-1
  // Einrückung zählt nur mit Option "Einrückung übernehmen" oder innerhalb einer Liste (dort ist sie Struktur).
  const keepsIndentAt=(line:number)=>opt.extended.indentation||listSpanLines[line]
  const walk=(list:Block[],depth:number,inCallout:Extract<Block,{kind:'callout'}>|null,fallback:ColorSpec|null|undefined)=>{
    for(const block of list){
      const first=lineOf(block.span.start),last=lineOf(Math.max(block.span.start,block.span.end))
      switch(block.kind){
        case 'blank':{colors[first]=block.colored;break}
        case 'paragraph':case 'heading':{for(let l=first;l<=last;l++){colors[l]=block.color;aligns[l]=paragraphAlignName(block.align)};break}
        case 'rule':{for(let l=first;l<=last;l++)colors[l]=block.color;break}
        case 'quote':{
          for(let l=first;l<=last;l++)quoteLinesSet.add(l)
          walk(block.children,depth,inCallout,block.color)
          // Das Zitat umfasst seine Zeilen: Zeilen ohne eigene Farbe bekommen die Farbe des Zitats.
          for(let l=first;l<=last;l++)if(colors[l]==null&&block.color)colors[l]=block.color
          break
        }
        case 'list':{
          for(let l=first;l<=last;l++)listSpanLines[l]=true
          // Inhalt eines Eintrags (Callouts, Absätze, Unterlisten) ist eigene Blockfolge im selben Zeilenmodell.
          const visit=(items:ListItem[])=>{for(const item of items){const l=lineOf(item.span.start);listItemLines.set(l,item);colors[l]=item.color;aligns[l]=paragraphAlignName(item.align);walk(item.blocks,depth,inCallout,null)}}
          visit(block.items)
          break
        }
        case 'code':{
          const codeFirst=first,codeLast=block.closed?last:lastLine
          if(!block.closed&&codeLast<=codeFirst)break
          // Mermaid-Block: wie eine Formel als Bild zeichnen; ohne Codeblock-Rahmen. Der Quelltext bleibt im Dokument.
          if(block.closed&&isMermaidLanguage(block.language)){mermaidBlocks.push({first:codeFirst,last:codeLast,language:block.language,marker:block.marker,closed:block.closed,band:block.band});const info:MathLineInfo={first:codeFirst,last:codeLast,tex:block.source,color:block.color,mermaid:true,language:block.language,band:block.band};for(let l=codeFirst;l<=codeLast;l++){mathLines[l]=info;colors[l]=block.color}break}
          codeBlocks.push({first:codeFirst,last:codeLast,language:block.language,marker:block.marker,closed:block.closed,band:block.band})
          for(let l=codeFirst;l<=codeLast;l++)colors[l]=block.color
          break
        }
        case 'callout':{
          const d=depth+1
          calloutNodes.push({first,last,depth:d,environment:block.environment,type:block.type,shadow:block.shadow,color:block.titleColor?{...block.titleColor,present:true}:null,frameInk:tileInkOf(block)})
          for(let l=first;l<=last;l++)calloutLinesSet.add(l)
          if(depth===0)for(let l=first;l<=last;l++)outer[l]=block.color
          colors[first]=null
          aligns[first]=paragraphAlignName(block.titleAlign)
          walk(block.children,d,block,block.color)
          break
        }
        case 'columns':{for(const mark of block.marks)columnMarks[lineOf(mark.start)]=mark.kind;for(const column of block.columns)walk(column,depth,inCallout,fallback);break}
        case 'math':{const info:MathLineInfo={first,last,tex:block.tex,color:block.color};for(let l=first;l<=last;l++){mathLines[l]=info;colors[l]=block.color}break}
        case 'table':{const info:TableLineInfo={first,last,block};for(let l=first;l<=last;l++){tableLines[l]=info;colors[l]=block.color}break}
        case 'footnote':{footnotes.push({first,last,label:block.label,color:block.color});walk(block.children,depth,inCallout,fallback);break}
      }
    }
  }
  walk(blocks,0,null,null)

  // Farbe je Zeile: Textzeilen ihre Blockfarbe, Zitatzeilen ohne eigene Farbe die Zitatfarbe.
  const paragraphColors:Array<ColorSpec|null>=rawLines.map((_,l)=>colors[l]??null)
  const calloutOuterColors:Array<ColorSpec|null>=outer.map(color=>color??null)

  // Callouts mit Schlüssel wie bisher: Zähler je Basis, Codeblöcke zuerst, Callouts in Schließreihenfolge.
  const folds:FoldRangeInfo[]=[]
  const counts=new Map<string,number>()
  const keyOf=(kind:'callout'|'code'|'footnote',first:number)=>{const base=`${kind}:${rawLines[first].trim()}`,occurrence=counts.get(base)||0;counts.set(base,occurrence+1);return `${base}:${occurrence}`}
  // Dokumentreihenfolge, damit die Schlüssel mit denen aus collectFoldRanges übereinstimmen.
  for(const block of [...codeBlocks,...mermaidBlocks].sort((a,b)=>a.first-b.first)){
    folds.push({key:keyOf('code',block.first),kind:'code',first:block.first,last:block.last,startOffset:offsets[block.first],endOffset:offsets[block.last]+rawLines[block.last].length})
  }
  const calloutsSorted=[...calloutNodes].sort((a,b)=>a.last-b.last||b.depth-a.depth)
  const layersByNode=new Map<typeof calloutNodes[number],CalloutLayerInfo>()
  for(const node of calloutsSorted){
    const indentColumns=keepsIndentAt(node.first)?indentationColumnsOf(rawLines[node.first]):0
    const key=keyOf('callout',node.first)
    folds.push({key,kind:'callout',first:node.first,last:Math.max(node.first,node.last),startOffset:offsets[node.first],endOffset:offsets[Math.max(node.first,node.last)]+rawLines[Math.max(node.first,node.last)].length,indentColumns})
    layersByNode.set(node,{key,first:node.first,last:Math.max(node.first,node.last),depth:node.depth,indent:indentColumns,indentColumns,environment:node.environment,type:node.type,shadow:node.shadow,color:node.color,frameInk:node.frameInk})
  }
  for(const note of footnotes){
    folds.push({key:keyOf('footnote',note.first),kind:'footnote',first:note.first,last:note.last,startOffset:offsets[note.first],endOffset:offsets[note.last]+rawLines[note.last].length})
  }
  folds.sort((a,b)=>a.first-b.first||b.last-a.last)
  // Schichten je Zeile, äußere zuerst
  const calloutsByLine:CalloutLayerInfo[][]=rawLines.map(()=>[])
  for(const node of [...calloutNodes].sort((a,b)=>a.first-b.first||b.last-a.last)){
    const layer=layersByNode.get(node)!
    for(let l=layer.first;l<=layer.last;l++)calloutsByLine[l].push(layer)
  }

  // Codezeilen
  const codeLines:Array<CodeLineInfo|undefined>=Array(rawLines.length)
  for(const block of codeBlocks){
    for(let l=block.first;l<=block.last;l++){
      const kind:'open'|'body'|'close'=l===block.first?'open':block.closed&&l===block.last?'close':'body'
      codeLines[l]={kind,language:block.language,first:block.first,last:block.last,band:block.band}
    }
  }

  // Listen- und Zitatgeometrie wie bisher, Nummern aus dem Baum
  const listLines:Array<ListLineInfo|undefined>=[]
  const quoteLines:Array<QuoteLineInfo|undefined>=[]
  for(let l=0;l<rawLines.length;l++){
    const raw=rawLines[l]
    const alignment=parseAlignmentPrefix(raw,opt.extended.alignment,opt.extended.textColors),quote=parseQuotePrefix(alignment.text)
    // Zitatzeilen tragen ihre Tiefe ohne die ">" der umgebenden Callouts; Callout-Zeilen blenden nur ihre ">" aus und behalten die Callout-Einrückung.
    if(quoteLinesSet.has(l)&&quote)quoteLines.push({prefixLength:alignment.length+quote[0].length,indent:keepsIndentAt(l)?quote[1].length:0,depth:Math.max(0,(quote[2].match(/>/g)||[]).length-calloutsByLine[l].length)})
    else if(calloutLinesSet.has(l)&&quote)quoteLines.push({prefixLength:alignment.length+quote[0].length,indent:keepsIndentAt(l)?quote[1].length:0,depth:0})
    else quoteLines.push(undefined)
    const quotePrefixLength=alignment.length+(quote?.[0].length||0)
    // Steht nach einer Spaltenmarkierung auf derselben Zeile ein Listeneintrag ("[!colbreak] - Text"), beginnt die Liste erst hinter der Markierung.
    const columnText=opt.extended.columns?columnMarkInLine(raw):null
    const afterColumnMark=columnText&&columnText.rest!==''?columnText.restStart:null
    const listBase=afterColumnMark??quotePrefixLength,listSource=raw.slice(listBase)
    const match=listSource.match(/^([ \t]{0,3})([-+*]|\d+[.)])([ \t]+|$)(.*)$/)
    const item=listItemLines.get(l)
    if(!match||!item){listLines.push(undefined);continue}
    // Die Einrückung wird aus dem Text zwischen Zitatpräfix und markerIndentLength gemessen. Nach einer Spaltenmarkierung steht dort nur die Markierung, die nicht eingerückt ist; daher endet der Bereich am Zitatpräfix.
    const markerIndentLength=listBase+match[1].length,indent=afterColumnMark!==null?0:indentationColumns(raw.slice(quotePrefixLength,markerIndentLength)),indentEnd=afterColumnMark!==null?quotePrefixLength:markerIndentLength,prefixLength=markerIndentLength+match[2].length+match[3].length,ordered=/^\d/.test(match[2])
    const taskMatch=!ordered?match[4].match(new RegExp(String.raw`^${TASK_BOX_SOURCE}(?=[ \t]|$)`)):null
    const task=taskMatch?{offset:offsets[l]+prefixLength,checked:taskIsChecked(taskMatch[1]),syntaxLength:taskMatch[0].length}:undefined
    listLines.push({prefixLength,indent,markerIndentLength:indentEnd,marker:ordered?`${item.number}${item.delimiter}`:task?'':'•',task})
  }

  // Ausblendung: die Zeile mit der Endmarkierung beginnt den Absatz.
  return {rawLines,offsets,footnotes,codeLines,codeBlocks,calloutsByLine,foldRanges:folds,listLines,quoteLines,paragraphColors,paragraphAligns:aligns,calloutOuterColors,mathLines,tableLines,listSpanLines,columnMarks,columnRegions}
}

// Parser-Ausrichtung ("justify" heißt im Editor "block"); leer heißt: keine Ausrichtung aus dem Baum.
export type ParagraphAlignName='left'|'right'|'center'|'block'
function paragraphAlignName(align:string|undefined):ParagraphAlignName|undefined{
  if(!align)return undefined
  return align==='justify'?'block':align as ParagraphAlignName
}

function indentationColumnsOf(raw:string){return indentationColumns(raw.match(/^[ \t]*/)?.[0]||'')}
