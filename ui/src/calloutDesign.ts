// Eigene Darstellung eines Callouts: Typ, Symbol, Schatten, Titel, Farben und Zustand (+/-/nicht klappbar).
// Geschrieben wird nur Kopf und die Farbmarke der ersten Körperzeile; der übrige Inhalt bleibt unverändert.
// Syntax: Kopf über CALLOUT_HEAD_SOURCE (markdownMarkers), Titelfarbe als "[!C:Text:Titelfläche]", Körperfarbe als "[!C+:Text:Hintergrund]" in der ersten Körperzeile.
import {CALLOUT_HEAD_SOURCE, readCalloutHead, splitCssColorPair} from './markdownMarkers'
import {CALLOUT_COLORS} from './markdownAnnotations'

export type CalloutDesign={
  type:string
  icon:string            // Symbolname aus der Symbolbibliothek, leer = Standardsymbol des Typs
  shadow:boolean
  marker:''|'+'|'-'      // '' nicht klappbar, '+' aufgeklappt, '-' eingeklappt
  title:string
  background:string      // Hintergrund des Körpers ('' = Standard)
  titleBackground:string // Titelfläche ('' = Standard)
  titleTextColor:string  // Schrift auf der Titelfläche ('' = automatisch hell/dunkel zur Titelfläche)
  textColor:string       // Textfarbe des Körpers ('' = Standard)
}

// Schrift auf der Titelfläche: hell auf dunklem Grund, dunkel auf hellem. Nicht-Hex-Farben bekommen Weiß.
export function titleTextFor(background:string){
  const hex=/^#([0-9a-f]{6})$/i.exec(background.trim())?.[1]
  if(!hex)return '#ffffff'
  const [r,g,b]=[0,2,4].map(index=>parseInt(hex.slice(index,index+2),16))
  return (r*299+g*587+b*114)/1000>145?'#1a202c':'#ffffff'
}

// Kopf des Callouts in einer Zeile: Position, Länge und Typ. Die erste Kennung mit bekanntem Typ zählt ("[!C:…]" und "[!a:…]" sind keine Callouts).
function findHead(line:string){
  const pattern=new RegExp(CALLOUT_HEAD_SOURCE,'gi')
  for(let match=pattern.exec(line);match;match=pattern.exec(line)){
    const head=readCalloutHead(line.slice(match.index))
    if(head&&Object.prototype.hasOwnProperty.call(CALLOUT_COLORS,head.type))return {index:match.index,length:head.length,head}
  }
  return null
}

// Farbmarken mit Gruppe 1 für "Text:Hintergrund".
const TITLE_COLOR=/^\[!C:([^\]]*)\](?:[ \t]+|$)/
const BODY_COLOR=/^\[!C\+:([^\]]*)\](?:[ \t]+|$)/
const BODY_LINE=/^[ \t]*>(?!=)[ \t]?/

function headText(design:CalloutDesign){
  const icon=design.icon||design.shadow?':'+design.icon:'',shadow=design.shadow?':shadow':''
  return `[!${design.type}${icon}${shadow}]${design.marker}`
}
function titleTail(design:CalloutDesign){
  const text=design.titleTextColor||(design.titleBackground?titleTextFor(design.titleBackground):'')
  const color=design.titleBackground||design.titleTextColor?`[!C:${text}:${design.titleBackground||'*'}]`:''
  return [color,design.title.trim()].filter(Boolean).join(' ')
}
// Farbmarke der Körperzeile; "*" bedeutet: diese Seite bleibt wie sie war (Standard).
function bodyMarkerText(design:CalloutDesign){
  if(!design.background&&!design.textColor)return ''
  return `[!C+:${design.textColor||'*'}:${design.background||'*'}]`
}

// Kopfzeile neu schreiben: Text vor dem Kopf (Einrückung, Zitat-">") bleibt, Titel und Titelfarbe werden ersetzt.
export function designHeaderLine(line:string,design:CalloutDesign){
  const found=findHead(line)
  if(!found)return line
  const before=line.slice(0,found.index)
  const tail=titleTail(design)
  return before+headText(design)+(tail?' '+tail:'')
}

// Liest Gestaltung und Körperfarbe aus einer Kopfzeile samt Körper; null, wenn an der Stelle kein Callout steht.
export function readCalloutDesign(lines:string[],index:number):CalloutDesign|null{
  const line=lines[index]??'',found=findHead(line)
  if(!found)return null
  const rest=line.slice(found.index+found.length).replace(/^[ \t]/,'')
  const titleColor=TITLE_COLOR.exec(rest)
  const titlePair=titleColor?splitCssColorPair(titleColor[1]):null
  const titleBackground=titlePair?.[1]??''
  const titleBackgroundValue=titleBackground==='*'?'':titleBackground
  // Die Schrift ist nur dann eine eigene Wahl, wenn sie von der automatischen abweicht.
  const titleText=titlePair&&titlePair[0]!=='*'&&titlePair[0]!==titleTextFor(titleBackgroundValue)?titlePair[0]:''
  const title=(titleColor?rest.slice(titleColor[0].length):rest).trim()
  const body=BODY_LINE.exec(lines[index+1]??'')
  const bodyColor=body?BODY_COLOR.exec(lines[index+1].slice(body[0].length)):null
  const pair=bodyColor?splitCssColorPair(bodyColor[1]):null
  return {
    type:found.head.type,
    icon:found.head.icon,
    shadow:found.head.shadow,
    marker:found.head.marker,
    title,
    background:pair&&pair[1]!=='*'?pair[1]:'',
    titleBackground:titleBackgroundValue,
    titleTextColor:titleText,
    textColor:pair&&pair[0]!=='*'?pair[0]:'',
  }
}

// Callout an Zeile index umgestalten: Kopf, Titel und Farbmarke der ersten Körperzeile. Der übrige Körper bleibt wörtlich erhalten.
export function designCalloutLines(lines:string[],index:number,design:CalloutDesign):string[]{
  const out=[...lines]
  const line=out[index]??''
  const found=findHead(line)
  if(!found)return out
  out[index]=designHeaderLine(line,design)
  const marker=bodyMarkerText(design)
  const lead=/^[ \t]*(?:>[ \t]?)+/.exec(line.slice(0,found.index))?.[0]||'> '
  const body=BODY_LINE.exec(out[index+1]??'')
  if(body){
    const raw=out[index+1].slice(body[0].length),colored=BODY_COLOR.test(raw),content=colored?raw.replace(BODY_COLOR,''):raw
    if(marker)out[index+1]=body[0]+marker+(content?' ':'')+content
    else if(colored)out[index+1]=(content&&!/[ \t]$/.test(body[0])?body[0]+' ':body[0])+content
  }else if(marker){
    out.splice(index+1,0,lead.replace(/[ \t]+$/,'')+' '+marker)
  }
  return out
}

// Neuer Callout aus einer Auswahl: Kopf, Körperzeilen (die Auswahl) mit Farbmarke in der ersten Zeile.
export function newCalloutLines(design:CalloutDesign,indent:string,bodyLines:string[]):string[]{
  const tail=titleTail(design)
  const header=`${indent}> ${headText(design)}${tail?' '+tail:''}`
  const marker=bodyMarkerText(design)
  if(!bodyLines.length)return [header,...(marker?[`${indent}> ${marker}`]:[])]
  return [header,...bodyLines.map((line,index)=>`${indent}> ${index===0&&marker?marker+' ':''}${line}`)]
}
