// Vereinfachter Download: entfernt die Auszeichnungen, die nur Achates darstellt, und lässt den übrigen Text unverändert.
// Codeblöcke, Display-Formeln, Code-Spans und Inline-Formeln bleiben vollständig erhalten.

import {IMAGE_ALT_SOURCE,MARK_RUN_SOURCE,columnEndAfterQuoteAt,columnEndAtLineTail,columnMarkOf} from './markdownMarkers'

// Dezimal-Spalte "--," in der Trennzeile wird zu rechtsbündig "--:".
const DELIMITER_ROW=/^[ \t|:\-,]+$/
// Fence mit optionalem Marker "+" oder "-" direkt nach den Backticks (Ein-/Ausklappen).
const FENCE_OPEN=/^(\s*)(`{3,}|~{3,})([+-]?)(.*)$/
const FENCE_CLOSE=/^\s*(`{3,}|~{3,})\s*$/
// Callout-Kopf "> [!typ]+"; Ausrichtungs- und Farbmarker davor gehören nicht dazu.
const CALLOUT_HEAD=new RegExp(String.raw`^([ \t]*(?:>[ \t]?)+)(?:${MARK_RUN_SOURCE})*\[!(?!(?:C|a)\])([A-Za-z0-9_-]+)\]([+-]?)(?=[ \t]|$)`,'i')
// Gültige Markierungen (markdownMarkers) an einer Stelle, an der der Parser sie liest: Zeilenanfang mit Zitat,
// Liste, Überschrift oder Fußnoten-Kennung. Ungültige Präfixe und Markierungen mitten im Text bleiben unverändert.
const LINE_START_MARKS=new RegExp(String.raw`^([ \t]*(?:>[ \t]?)*(?:(?:[-+*]|\d+[.)]|#{1,6})[ \t]+|\[\^[^\]\s]+\]:[ \t]+)?)(?:${MARK_RUN_SOURCE})+`)
// Markierungen am Anfang des Callout-Titels (nach "[!typ]").
const CALLOUT_TITLE_MARKS=new RegExp(String.raw`^([ \t]*)(?:${MARK_RUN_SOURCE})+`)
// Markierungen am Zellenanfang einer Tabellenzeile.
const TABLE_CELL_MARKS=new RegExp(String.raw`(\|[ \t]*)(?:${MARK_RUN_SOURCE})+`,'g')
// Markierungen am Zeilenanfang vor einer Fence-Zeile.
const LEADING_MARKERS=new RegExp(String.raw`^([ \t]*)(?:${MARK_RUN_SOURCE})+`)
// Bereiche, die unverändert bleiben: Code-Spans und Inline-Formeln.
const PROTECTED=/(`[^`\n]*`|\$[^$\n]+\$)/

// Farbklammern "++(…)…++" werden auf der ganzen Zeile gesucht, damit sie auch Code-Spans und Formeln umschließen.
// Code und Formeln selbst werden dabei übersprungen.
const COLOR_TOKENS=/`[^`\n]*`|\$[^$\n]+\$|\+\+\((?:[^()]|\([^()]*\))*\)|\+\+/g

function unwrapColors(text:string){
  const drop:Array<[number,number]>=[]
  let opener:RegExpMatchArray|null=null
  for(const token of text.matchAll(COLOR_TOKENS)){
    const value=token[0]
    if(value.startsWith('`')||value.startsWith('$'))continue
    if(value.startsWith('++('))opener=token
    else if(opener){
      drop.push([opener.index!,opener[0].length],[token.index!,value.length])
      opener=null
    }
  }
  let out='',position=0
  for(const [start,length] of drop.sort((a,b)=>a[0]-b[0])){
    out+=text.slice(position,start)
    position=start+length
  }
  return out+text.slice(position)
}

function simplifyInline(text:string){
  return text
    // Bildgröße "|300x200" im Alt-Text und Bildausrichtung "|left" im Ziel entfallen.
    .replace(new RegExp(String.raw`!\[(${IMAGE_ALT_SOURCE})\]\(([^)]+)\)`,'g'),(_,alt:string,target:string)=>`![${alt.replace(/\|\d+(?:x\d+)?$/,'')}](${target.trim().replace(/\|(?:left|center|right)$/i,'').trim()})`)
    // Hochstellung "^text^" und Tiefstellung "~text~" (nicht "~~" für Durchgestrichen).
    .replace(/(?<!\[)\^(?!\s)([^^\n[]*?[^\s^[])\^/g,'$1')
    .replace(/(?<![~\\])~(?![~\s])([^~\n]*?[^\s~])~(?!~)/g,'$1')
    // Interne Verweise "[[Ziel|Anzeige]]" werden zu normalem Text.
    .replace(/\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/g,(_,target:string,alias:string|undefined)=>alias||target)
}

function simplifyLine(line:string){
  const head=CALLOUT_HEAD.exec(line)
  const keep=head?`${head[1]}[!${head[2]}]${head[3]}`:''
  let rest=line.slice(head?head[0].length:0)
  if(head)rest=rest.replace(CALLOUT_TITLE_MARKS,'$1')
  else{
    rest=rest.replace(LINE_START_MARKS,'$1')
    if(/^[ \t]*\|/.test(rest))rest=rest.replace(TABLE_CELL_MARKS,'$1')
  }
  const simplified=keep+unwrapColors(rest).split(PROTECTED).map((part,index)=>index%2?part:simplifyInline(part)).join('')
  // Leerraum am Zeilenende, der durch entfernte Marker entstanden ist, wird abgeschnitten.
  return simplified===line?line:simplified.replace(/[ \t]+$/,'')
}

export function simplifyMarkdown(source:string){
  let fence:string|null=null
  let display=false
  return source.replace(/\r\n?/g,'\n').split('\n').map(line=>{
    if(fence){
      const close=FENCE_CLOSE.exec(line)
      if(close&&close[1][0]===fence[0]&&close[1].length>=fence.length)fence=null
      return line
    }
    if(display){
      if(line.trim()==='$$')display=false
      return line
    }
    // Achates-Marker vor dem Fence (z. B. "[!c:red:yellow]~~~json") zählen nicht zur Fence-Erkennung, sonst bliebe der Codeblock offen.
    const bare=line.replace(LEADING_MARKERS,'$1')
    const open=FENCE_OPEN.exec(bare)
    if(open){
      fence=open[2]
      return `${open[1]}${open[2]}${open[4].replace(/^\s+/,'')}`
    }
    if(line.trim()==='$$'){
      display=true
      return line
    }
    // "===" ist keine Markdown-Trennlinie (Obsidian zeigt es als Text); die App stellt es als Linie dar, daher entfällt die Zeile.
    if(/^\s*={3,}\s*$/.test(line))return ''
    // Spaltenmarkierungen "[!col]", "[!colbreak]", "[!colend]" sind nur Achates-Darstellung; der Text bleibt erhalten (auch der Text nach "[!colend] ").
    // "[!colend]" am Zeilenende nach Text: nur die Markierung fällt weg.
    const tail=Math.max(columnEndAtLineTail(line),columnEndAfterQuoteAt(line))
    if(tail>=0)return simplifyLine(line.slice(0,tail).trimEnd())
    const columnMark=columnMarkOf(line)
    if(columnMark)return columnMark.rest?simplifyLine(columnMark.rest):''
    if(DELIMITER_ROW.test(line)&&line.includes('|'))return line.replace(/-,(?=[ \t]*(?:\||$))/g,'-:')
    return simplifyLine(line)
  }).join('\n')
}
