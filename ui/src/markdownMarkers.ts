// Zentrale Syntax der Achates-Markierungen: Ausrichtung [!a:…], Ende [!a], Textfarbe [!C:fg:bg], Dauerfarbe [!C+:…] und Zurücksetzen [!C].
// Parser, Editor, Export und Ordnerexport lesen diese Markierungen nur von hier.
// Eine Markierung gilt nur, wenn direkt danach Leerraum folgt. Steht sie allein am Zeilenende, ist sie Text, überall gleich.
// Die Muster haben keine Gruppen; Gruppen gibt es nur in den Lesefunktionen unten.

import type {ColorSpec} from './markdownBlocks'

export type ParagraphAlignName='left'|'right'|'center'|'block'

// Was nach einer Markierung stehen muss: Leerraum oder Zeilenende. Diese Regel gilt für alle Stellen gleich.
// Nur hier ändern: `[ \t]+` verlangt Leerraum (eine Zeile "[!a:right+]" allein gilt dann nicht mehr).
export const MARK_END_SOURCE=String.raw`(?:[ \t]+|$)`

// Trennung zwischen "#" und Titel. Mit Tab-Option hält ein Tab den Titel auf dem nächsten Tabstopp; der Tab ist dann Text und wird nicht ausgeblendet.
export const HEADING_SEP_SOURCE=String.raw`(?:[ \t]+|$)`
export const HEADING_TAB_SEP_SOURCE=String.raw`(?:[ ]*(?=\t)|[ \t]+|$)`
export const headingSepSource=(tabStops:boolean)=>tabStops?HEADING_TAB_SEP_SOURCE:HEADING_SEP_SOURCE

// Einzelne Markierungen als Muster ohne Anker.
export const ALIGN_MARK_SOURCE=String.raw`\[!a:(?:left|right|center|block)\+?\]`
export const ALIGN_END_MARK_SOURCE=String.raw`\[!a\]`
export const COLOR_MARK_SOURCE=String.raw`\[!C\+?:[^\]]*\]`
export const COLOR_RESET_MARK_SOURCE=String.raw`\[!C\]`
// Markierung samt dem Leerraum danach, für Muster, die Markierungen am Stück erkennen.
export const MARK_RUN_SOURCE=String.raw`(?:(?:${ALIGN_MARK_SOURCE}|${ALIGN_END_MARK_SOURCE}|${COLOR_MARK_SOURCE}|${COLOR_RESET_MARK_SOURCE})${MARK_END_SOURCE})`
// Beliebige [!…]-Markierung samt Leerraum (z. B. vor einer Fence-Zeile).
export const ANY_MARK_SOURCE=String.raw`\[![^\]\n]*\]`
// Alt-Text eines Bildes: darf eine Klammerebene enthalten ("[50 fps]"), sonst endet er zu früh.
export const IMAGE_ALT_SOURCE=String.raw`(?:[^\[\]\n]|\[[^\[\]\n]*\])*`
export const ANY_MARK_RUN_SOURCE=String.raw`(?:${ANY_MARK_SOURCE}${MARK_END_SOURCE})`
// Farbmarkierung samt Leerraum, für die Suche innerhalb einer Zeile.
export const COLOR_MARK_RUN_SOURCE=String.raw`${COLOR_MARK_SOURCE}${MARK_END_SOURCE}`
// Zurücksetzung samt Leerraum.
export const COLOR_RESET_MARK_RUN_SOURCE=String.raw`${COLOR_RESET_MARK_SOURCE}${MARK_END_SOURCE}`

// Ganze Markierung als Token (z. B. nach Trennung an Leerzeichen).
export const ALIGN_MARK_TOKEN=new RegExp(`^${ALIGN_MARK_SOURCE}$`,'i')
export const ALIGN_END_MARK_TOKEN=new RegExp(`^${ALIGN_END_MARK_SOURCE}$`,'i')

// Zeile, die mit Ausrichtungsmarken beginnt (Dauerausrichtung und Ende), z. B. vor einer Fußnote.
export const ALIGN_LEAD=new RegExp(String.raw`^(?:(?:${ALIGN_MARK_SOURCE}|${ALIGN_END_MARK_SOURCE})${MARK_END_SOURCE})+`,'i')

// Leseformen am Textanfang. Jede Form verlangt MARK_END_SOURCE danach und konsumiert es.
const ALIGN_AT=new RegExp(String.raw`^\[!a:(left|right|center|block)(\+?)\]${MARK_END_SOURCE}`,'i')
const ALIGN_END_AT=new RegExp(String.raw`^\[!a\]${MARK_END_SOURCE}`,'i')
const COLOR_RESET_AT=new RegExp(String.raw`^\[!C\]${MARK_END_SOURCE}`,'i')
const COLOR_AT=new RegExp(String.raw`^\[!C(\+?):([^\]]*)\]${MARK_END_SOURCE}`,'i')

// "*" in einer Farbe: diese Seite (Schrift oder Hintergrund) bleibt wie bisher, z. B. "[!C:*:red]" ändert nur den Hintergrund.
export const KEEP_COLOR='*'
// Gültige CSS-Farbe für Markierungen; "transparent" gibt es nicht, dafür steht "*" bzw. eine leere Seite.
export function isCssColorValue(value:string){const color=value.trim();return Boolean(color&&!/^transparent$/i.test(color)&&typeof CSS!=='undefined'&&CSS.supports('color',color))}
export function colorValueValid(value:string,isCssColor:(value:string)=>boolean){return value===KEEP_COLOR||isCssColor(value)}
// Ersetzt "*" durch die bisherige Farbe (base); ohne sie bleibt es bei der Standardfarbe ''. Ohne "*" wird die Farbe unverändert zurückgegeben.
export function keepColorFrom(color:ColorSpec,base:ColorSpec|null):ColorSpec{
  if(color.foreground!==KEEP_COLOR&&color.background!==KEEP_COLOR)return color
  return {...color,foreground:color.foreground===KEEP_COLOR?base?.foreground??'':color.foreground,background:color.background===KEEP_COLOR?base?.background??'':color.background}
}

// Zwei Farben "fg:bg" trennt der erste Doppelpunkt außerhalb von Klammern und Anführungszeichen (z. B. rgb(1,2,3)).
export function splitCssColorPair(value:string){let depth=0,quote='';for(let index=0;index<value.length;index++){const char=value[index];if(quote){if(char==='\\')index++;else if(char===quote)quote='';continue}if(char==='"'||char==="'"){quote=char;continue}if(char==='(')depth++;else if(char===')')depth=Math.max(0,depth-1);else if(char===':'&&depth===0)return [value.slice(0,index).trim(),value.slice(index+1).trim()] as const}return null}

// Farbwert aus dem Inhalt einer [!C…]-Markierung. Ohne Trennung oder mit ungültiger Farbe ist sie ungültig.
export function colorSpec(value:string,persistent:boolean,isCssColor:(value:string)=>boolean):ColorSpec{
  const pair=splitCssColorPair(value),foreground=pair?pair[0]:value.trim(),background=pair?pair[1]:''
  return {foreground,background,invalid:!pair||!colorValueValid(foreground,isCssColor)||!colorValueValid(background,isCssColor),persistent}
}

// Alle Markierungen am Textanfang: Länge samt Leerraum, Ausrichtung und Farbe. Die letzte Markierung eines Typs gewinnt.
export type LeadingMarks={
  length:number
  align:ParagraphAlignName|''           // eigene Ausrichtung dieses Blocks
  alignPersistent:string|null           // null ohne Dauer-Marke, '' bei [!a], sonst die Ausrichtung von [!a:x+]
  color:ColorSpec|'reset'|null          // Einzelfarbe bzw. Zurücksetzen
  persistent:ColorSpec|null             // letzte Dauerfarbe [!C+:…] der Zeile
}
export function readLeadingMarks(text:string,flags:{alignment:boolean;textColors:boolean},isCssColor:(value:string)=>boolean):LeadingMarks{
  const marks:LeadingMarks={length:0,align:'',alignPersistent:null,color:null,persistent:null}
  for(;;){
    const rest=text.slice(marks.length)
    let m:RegExpExecArray|null
    if(flags.alignment&&(m=ALIGN_AT.exec(rest))){marks.align=m[1].toLowerCase() as ParagraphAlignName;if(m[2])marks.alignPersistent=marks.align}
    else if(flags.alignment&&(m=ALIGN_END_AT.exec(rest)))marks.alignPersistent=''
    else if(flags.textColors&&(m=COLOR_RESET_AT.exec(rest)))marks.color='reset'
    else if(flags.textColors&&(m=COLOR_AT.exec(rest))){const spec=colorSpec(m[2],m[1]==='+',isCssColor);marks.color=spec;if(spec.persistent)marks.persistent=spec}
    else return marks
    marks.length+=m[0].length
  }
}

// Einzelne Farbmarkierung [!C:…] bzw. [!C+:…] am Textanfang; null, wenn keine vorliegt.
export function readColorMark(text:string,isCssColor:(value:string)=>boolean):{length:number;color:ColorSpec}|null{
  const m=COLOR_AT.exec(text)
  return m?{length:m[0].length,color:colorSpec(m[2],m[1]==='+',isCssColor)}:null
}

// Länge der Zurücksetzung [!C] am Textanfang, 0 wenn keine vorliegt.
export function readColorReset(text:string):number{return COLOR_RESET_AT.exec(text)?.[0].length??0}

// Inhaltsverzeichnis des Lesemodus als eigene Zeile: "[!index]", "[!index:tag1,tag2]", mit Titel "[!index(Titel)]" bzw. "[!index(Titel):tag1,tag2]".
// Davor dürfen Ausrichtungs- und Farbmarken stehen, z. B. "[!a:center] [!index]". Außerhalb des Lesemodus bleibt es Text.
export const INDEX_MARK_SOURCE=String.raw`\[!index(?:\([^)\]\n]*\))?(?::[^\]\n]*)?\]`
const INDEX_MARK_LINE=new RegExp(String.raw`^[ \t]*(?:${MARK_RUN_SOURCE})*(${INDEX_MARK_SOURCE})[ \t]*$`,'i')
const INDEX_MARK_PREFIX='[!index'.length
// Titel und Tags einer Inhaltsverzeichnis-Zeile. Titel unverändert, Tags in Kleinschreibung; ohne Angabe eine leere Liste (alle Seiten). null, wenn die Zeile keine Markierung ist.
export function indexMarkParts(line:string):{title:string;tags:string[]}|null{
  const match=INDEX_MARK_LINE.exec(line)
  if(!match)return null
  const inner=match[1].slice(INDEX_MARK_PREFIX,-1)
  const titled=/^\(([^)\]\n]*)\)/.exec(inner)
  const tags=(titled?inner.slice(titled[0].length):inner).replace(/^:/,'').split(',').map(tag=>tag.trim().toLocaleLowerCase()).filter(Boolean)
  return {title:titled?.[1].trim()??'',tags}
}

// Spalten: "[!col]" beginnt einen Abschnitt, "[!colbreak]" beginnt die nächste Spalte, "[!colend]" schließt den Abschnitt.
// Die Zahl der Spalten ergibt sich aus den Umbrüchen: jedes "[!colbreak]" fügt eine Spalte hinzu. Ohne Umbruch ist der Abschnitt eine Spalte.
// Breite: "[!col:W]" gilt für die erste Spalte, "[!colbreak:W]" für die Spalte, die dort beginnt. W ist eine Zahl ohne Zeichen (Pixel: "[!col:200]" = 200px) oder mit "%" (Anteil der Restbreite: "[!col:20%]"). Spalten ohne Angabe teilen sich den Rest zu gleichen Teilen.
// Trennlinie: "|" an einer Markierung zeichnet eine Linie an der rechten Kante genau dieser Spalte, also "[!col|]" für die erste, "[!colbreak|]" für die Spalte, die dort beginnt. Jede Spalte hat ihre eigene Linie. Das Raster "[!col:!]" erzwingt das Nebeneinander auch auf schmalen Bildschirmen und steht nur bei "[!col]". "|" lässt sich mit Breite kombinieren: "[!col:200|]", "[!colbreak:20%|]", "[!col:!20%]".
// Die Markierung darf weitere Elemente in ihrer Zeile haben (nach einem Leerzeichen): rest ist dieser Text, restStart seine Position in der Zeile.
// "[!col]" mit Text: der Text ist die erste Zeile der ersten Spalte; "[!colbreak]" mit Text: erste Zeile der neuen Spalte; "[!colend]" mit Text: Text nach dem Abschnitt.
// Eine Breite: Zahl, optional mit "%" (Anteil der Restbreite); ohne "%" Pixel.
export type ColumnWidth={value:number;unit:'px'|'%'}
export type ColumnMark=({kind:'start';rule:boolean;forced?:boolean;width?:ColumnWidth}|{kind:'break';rule:boolean;width?:ColumnWidth}|{kind:'end'})&{rest:string;restStart:number}
// Quelle für Breiten "200", "20.5" oder "20%"; daraus werden alle Regexe dieser Datei gebaut.
const COLUMN_WIDTH_SOURCE=String.raw`\d+(?:\.\d+)?%?`
// Direkt nach der Markierung (ohne Leerzeichen) dürfen ein Bild "![...]" oder eine Steuermarkierung "[!...]" folgen. Nach "[!colbreak]" darf direkt Text oder Code folgen ("[!colbreak]Text"), ohne Zeilenumbruch.
// Gruppen: 1 Markierung mit Einrückung, 2 colend, 3 colbreak, 4 Breite von colbreak, 5 "|" von colbreak, 6 col, 7 "!" (erzwungen), 8 Breite von col, 9 "|" von col, 10 Abstand, 11 Text dahinter.
const COLUMN_LINE=new RegExp(String.raw`^([ \t]*\[!(?:(colend)|(colbreak)(?::(${COLUMN_WIDTH_SOURCE}))?(\|)?|(col)(?::(!?)(${COLUMN_WIDTH_SOURCE})?)?(\|)?)\])(?:([ \t]+|(?=!\[|\[!)|(?<=\[!colbreak[^\]]*\])(?=\S))(.*?))?[ \t]*$`,'i')
// Schreibweise für den Editor: Start, Umbruch und Ende.
export const COLUMN_START_MARK='[!col]'
export const COLUMN_BREAK_MARK='[!colbreak]'
export const COLUMN_END_MARK='[!colend]'
// Spaltenmarkierung vor einem Bild in derselben Zeile (z.B. "[!col:200] ![…](…)" oder "[!colend]![…](…)"); Quelle für Regexe, damit die Schreibweise nur hier steht.
export const COLUMN_MARK_PREFIX_SOURCE=String.raw`\[!(?:col(?::!?(?:${COLUMN_WIDTH_SOURCE})?)?\|?|colbreak(?::(?:${COLUMN_WIDTH_SOURCE}))?\|?|colend)\][ \t]*`
const parseColumnWidth=(part:string):ColumnWidth=>part.endsWith('%')?{value:Number(part.slice(0,-1)),unit:'%'}:{value:Number(part),unit:'px'}
// Steuercodes vor der Spaltenmarkierung (Ausrichtung, Farbe, Zurücksetzen), auch mehrere hintereinander: "[!C+:#fafafa:#505050] [!col]". Sie werden übersprungen; restStart zählt trotzdem ab Zeilenanfang.
const LEADING_CONTROL_RE=new RegExp(String.raw`^[ \t]*(?:${MARK_RUN_SOURCE})*`,'i')
// enabled=false: die Spaltenmarkierungen sind dann Text (Schalter "Spalten erlauben").
export function columnMarkOf(line:string,enabled=true):ColumnMark|null{
  const skip=enabled?LEADING_CONTROL_RE.exec(line)![0].length:0
  const match=enabled?COLUMN_LINE.exec(line.slice(skip)):null
  if(!match)return null
  const rest=match[11]??'',restStart=skip+match[1].length+(match[10]?.length??0)
  if(match[2]!==undefined)return {kind:'end',rest,restStart}
  // Breite 0 ist ungültig; dann bleibt die Zeile Text.
  const isBreak=match[3]!==undefined,widthPart=isBreak?match[4]:match[8]
  const width=widthPart===undefined?undefined:parseColumnWidth(widthPart)
  if(width&&width.value<=0)return null
  if(isBreak)return {kind:'break',rule:match[5]!==undefined,...(width?{width}:{}),rest,restStart}
  return {kind:'start',rule:match[9]!==undefined,...(match[7]==='!'?{forced:true}:{}),...(width?{width}:{}),rest,restStart}
}

// Wie columnMarkOf, aber für Zeilen aus dem Quelltext: vor der Markierung darf das ">" eines Callouts oder Zitats stehen. restStart zählt ab Zeilenanfang.
const QUOTE_LEAD=/^(?:[ \t]*>(?!=)[ \t]?)*/
export function columnMarkInLine(line:string,enabled=true):ColumnMark|null{
  const lead=QUOTE_LEAD.exec(line)![0]
  const mark=columnMarkOf(line.slice(lead.length),enabled)
  return mark&&{...mark,restStart:mark.restStart+lead.length}
}

// Zitat- und Callout-Präfix ">" am Zeilenanfang (mehrfach möglich); der Container liest es, auch wenn eine Zeile geteilt wird.
export const quoteLeadOf=(line:string)=>QUOTE_LEAD.exec(line)![0]
// "[!colend]" am Zeilenende nach Text (z.B. "letzte Zeile [!colend]"): der Text gehört noch zur Spalte, die Markierung belegt keine eigene Zeile.
// Liefert die Position der Markierung in der Zeile, -1 wenn es keine solche gibt (Zeilenanfang und Text dahinter zählen nicht hier).
const COLUMN_END_TAIL=/\[!colend\][ \t]*$/i
export function columnEndAtLineTail(line:string,enabled=true):number{
  if(!enabled)return -1
  const lead=QUOTE_LEAD.exec(line)![0]
  const body=line.slice(lead.length)
  const match=COLUMN_END_TAIL.exec(body)
  if(!match||body.slice(0,match.index).trim()==='')return -1
  return lead.length+match.index
}
// "[!colend]" allein hinter einem Zitat-">" ("> >[!colend]"): liefert die Position der Markierung, -1 sonst. Das ">" davor ist eine leere Zitatzeile und bleibt sichtbar; ohne ">" ist die Zeile eine Markierungszeile (siehe isMarkerOnlyLine).
const COLUMN_END_AFTER_QUOTE=/^\[!colend\][ \t]*$/i
export function columnEndAfterQuoteAt(line:string,enabled=true):number{
  if(!enabled)return -1
  const lead=QUOTE_LEAD.exec(line)![0]
  return lead!==''&&COLUMN_END_AFTER_QUOTE.test(line.slice(lead.length))?lead.length:-1
}

// Aufgabenkästchen am Anfang eines Listenpunkts. "[ ]" offen und "[x]" erledigt sind in HTML anklickbar.
// "[-]" (offen) und "[+]" (erledigt) sind fest: der Zustand steht im Text, in HTML lässt er sich nicht anklicken. Geändert wird er im Text bzw. im Editor per Klick.
export type TaskState=' '|'x'|'+'|'-'
// Zeichen zwischen den Klammern. Quelle ohne Gruppe (für Muster, die nur prüfen) und mit Gruppe 1 für den Zustand (für Lesefunktionen).
export const TASK_BOX_MARK_SOURCE=String.raw`\[[ xX+\-]\]`
export const TASK_BOX_SOURCE=String.raw`\[([ xX+\-])\]`
// Kästchen direkt nach dem Listenzeichen, mit Leerraum danach (oder Zeilenende). Gruppe 1 ist der Zustand.
export const TASK_PREFIX_RE=new RegExp(String.raw`^${TASK_BOX_SOURCE}(?:[ \t]+|$)`)
// Zustand aus dem Zeichen zwischen den Klammern; "X" zählt wie "x".
export const normalizeTaskState=(char:string):TaskState=>(char.toLowerCase() as TaskState)
// Erledigt sind "[x]" und "[+]".
export const taskIsChecked=(state:string)=>{const lower=state.toLowerCase();return lower==='x'||lower==='+'}
// Fest sind "[+]" und "[-]": in HTML nicht anklickbar.
export const taskIsFixed=(state:string)=>state==='+'||state==='-'
// Zustand nach einem Klick im Editor: offen ↔ erledigt, fest bleibt fest ("[+]" ↔ "[-]").
export const taskNextState=(state:string):TaskState=>state==='+'?'-':state==='-'?'+':taskIsChecked(state)?' ':'x'

// Callout-Kopf "[!typ]" mit optionalem Symbol und Schatten: "[!typ:symbol]", "[!typ:symbol:shadow]", "[!typ::shadow]" (Symbol leer). Das Symbol ist ein Name aus der Symbolbibliothek oder ein Unicode-Zeichen (z. B. "★"). Danach optional "+" oder "-".
// Gruppen: 1 Typ, 2 Symbol (leer bei "::"), 3 "shadow", 4 Zustand "+"/"-". Nur hier ändern; Parser, Editor und Export lesen den Kopf über readCalloutHead.
export const CALLOUT_HEAD_SOURCE=String.raw`\[!([A-Za-z0-9_-]+)(?::([^\]:\s]*))?(?::(shadow))?\]([+-]?)`
const CALLOUT_HEAD_AT=new RegExp(String.raw`^${CALLOUT_HEAD_SOURCE}(?=[ \t]|$)`,'i')
export type CalloutHead={length:number;type:string;icon:string;shadow:boolean;marker:''|'+'|'-'}
// Kopf am Textanfang (ohne Zitat-">" und ohne Markierungen davor); null, wenn kein Callout-Kopf vorliegt.
export function readCalloutHead(text:string):CalloutHead|null{
  const m=CALLOUT_HEAD_AT.exec(text)
  if(!m)return null
  return {length:m[0].length,type:m[1].toLowerCase(),icon:m[2]??'',shadow:m[3]!==undefined,marker:(m[4]||'') as ''|'+'|'-'}
}
// Ersetzt nur den Typ im Kopf (Symbol, Schatten und Zustand bleiben); null, wenn kein Callout-Kopf vorliegt. Führende Leerzeichen/Tabs bleiben erhalten.
export function replaceCalloutHeadType(text:string,type:string):string|null{
  const lead=/^[ \t]*/.exec(text)![0]
  const m=CALLOUT_HEAD_AT.exec(text.slice(lead.length))
  if(!m)return null
  const typeStart=lead.length+2
  return text.slice(0,typeStart)+type+text.slice(typeStart+m[1].length)
}

// Bekannter Name zwischen [! und ], also Ausrichtung, Farbe, Inhaltsverzeichnis oder Spalte. Für die Erkennung unbekannter Präfixe.
// Spaltenmarkierung als ganzer Name ("col:200", "colbreak:20%", "colend"); nutzt columnMarkOf, damit die Schreibweise nur an einer Stelle steht.
const isColumnMarkName=(name:string)=>{const mark=columnMarkOf(`[!${name}]`);return mark!==null&&mark.rest===''}
export function isKnownMarkName(name:string,flags:{alignment:boolean;textColors:boolean;columns:boolean}){
  return (flags.alignment&&/^a(?::(?:left|right|center|block)\+?)?$/i.test(name))||(flags.textColors&&/^C\+?(?::[^\]]*)?$/i.test(name))||/^index(?:\([^)\]]*\))?(?::[^\]]*)?$/i.test(name)||(flags.columns&&isColumnMarkName(name))
}

// Zeile ohne sichtbaren Inhalt außer Steuer- und Spaltenmarkierungen ("[!col]", "[!C+:…] [!colbreak]", "[!colend]"): sie zählt wie eine Leerzeile. Leere Zeilen selbst gelten hier nicht.
export function isMarkerOnlyLine(line:string,flags:{alignment:boolean;textColors:boolean;columns:boolean}):boolean{
  const column=columnMarkInLine(line,flags.columns)
  if(column)return column.rest===''
  const body=line.trim()
  if(!body)return false
  const controls=readLeadingMarks(body,{alignment:flags.alignment,textColors:flags.textColors},()=>true).length
  return controls>0&&body.slice(controls).trim()===''
}
