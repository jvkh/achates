import {t} from './i18n'
import {FOOTNOTE_GAP_PX,footnoteLabelText} from './footnoteTokens'
import {highlightCode} from './codeHighlight'
import type {ExtendedMarkdownOptions, RuleStyle} from './MarkdownCanvasEditor'
import {normalizeNbspArtifacts, separateAttachedMarkdownHeadings} from './markdownCheckbox'
import {headingSlug} from './workspaceDialogs'
import {escapeHtml, exportDocument} from './htmlExportTemplate'
import {formulaHtml, katexStylesheet} from './mathFormula'
import {isMermaidLanguage, mermaidExportScript} from './mermaidDiagram'
import {isCssColorValue, taskIsChecked, taskIsFixed} from './markdownMarkers'
import {tileInkOf} from './markdownAnnotations'
import {mediaKindOf,mediaMimeOf} from './mediaFiles'
import {calloutIconMarkup, isCalloutIconName, preloadCalloutIcons} from './calloutIcon'
import {CALLOUT_LABELS, parseNote, type Block, type ColorSpec, type Inline, type ListItem} from './markdownBlocks'
import {indexExportMarkdown, type ReaderTreeItem} from './readerIndex'

// Akzentfarbe und Symbol je Callout-Typ, wie in der Leseansicht.
const CALLOUT_STYLES:Record<string,{accent:string;icon:string}>={tile:{accent:'#718096',icon:''},note:{accent:'#718096',icon:'✎'},abstract:{accent:'#35a4d6',icon:'▤'},summary:{accent:'#35a4d6',icon:'▤'},tldr:{accent:'#35a4d6',icon:'▤'},info:{accent:'#35a4d6',icon:'ⓘ'},todo:{accent:'#35a4d6',icon:'☐'},tip:{accent:'#39a86b',icon:'✦'},hint:{accent:'#39a86b',icon:'✦'},important:{accent:'#39a86b',icon:'✦'},success:{accent:'#39a86b',icon:'✓'},check:{accent:'#39a86b',icon:'✓'},done:{accent:'#39a86b',icon:'✓'},question:{accent:'#d8a72e',icon:'?'},help:{accent:'#d8a72e',icon:'?'},faq:{accent:'#d8a72e',icon:'?'},warning:{accent:'#e28b2f',icon:'⚠'},caution:{accent:'#e28b2f',icon:'⚠'},attention:{accent:'#e28b2f',icon:'⚠'},failure:{accent:'#d94b54',icon:'×'},fail:{accent:'#d94b54',icon:'×'},missing:{accent:'#d94b54',icon:'×'},danger:{accent:'#d94b54',icon:'⚠'},error:{accent:'#d94b54',icon:'⚠'},bug:{accent:'#d94b54',icon:'⚑'},example:{accent:'#9b6dd1',icon:'❖'},quote:{accent:'#718096',icon:'❞'},cite:{accent:'#718096',icon:'❞'}}

// Schalter aus den Einstellungen, die die Ansicht beeinflussen.
export type ExportView={ligatures:boolean;italicMuted:boolean;codeHighlighting:boolean;codeFolding:boolean}
// Innerhalb einer Fußnote gilt nur deren eigene Farbe; "box" = Inhalt erbt keine Dauerfarbe.
type PaintMode='box'|null
type OutlineEntry={level:number;text:string;id:string}
// Liefert für Links auf andere exportierte Notizen die Ziel-URL relativ zur Ausgabedatei; sonst null.
export type LinkResolver={href:(href:string)=>string|null;wiki:(target:string)=>string|null}
// Inhaltsverzeichnis-Zeilen im Export: tree sind die Notizen, die erreichbar sind; href liefert den Markdown-Link (null = nur Text).
export type IndexExport={tree:ReaderTreeItem[];href?:(path:string)=>string|null}
// slot: Lage einer Spalte; 'inside' = mittlere Spalte, 'after' = letzte Spalte, sonst undefined (erste Spalte bzw. keine Spalte).
type Ctx={notePath:string;view:ExportView;images:Set<string>;math:boolean;mermaid:boolean;paint:PaintMode;headings:OutlineEntry[];slugs:Map<string,number>;inCallout?:boolean;links?:LinkResolver;preview?:boolean;slot?:'inside'|'after'}

// Eindeutiger Anker je Überschrift wie bei GitHub: „titel“, dann „titel-1“, „titel-2“ …
function headingId(text:string,ctx:Ctx){
  const base=headingSlug(text)||'abschnitt'
  const seen=ctx.slugs.get(base)??0
  ctx.slugs.set(base,seen+1)
  return seen?`${base}-${seen}`:base
}

// Klartext eines gerenderten Inline-HTML; das Template ist inert, es lädt keine Bilder.
function plainText(html:string){
  const template=document.createElement('template')
  template.innerHTML=html
  return template.content.textContent?.trim()??''
}

// Programmierligaturen wie in der Leseansicht (gleiche Reihenfolge wie dort).
const LIGATURES:Array<[string,string]>=[['<==>','⟺'],['<-->','⟷'],['<->','↔'],['!==','≢'],['===','≡'],['==>','⇒'],['<==','⇐'],['-->','⟶'],['<--','⟵'],['->','→'],['<-','←'],['=>','⇒'],['<=','≤'],['>=','≥'],['!=','≠'],['<>','≠'],['&&','∧'],['||','∨'],['::','∷'],['...','…']]
function applyLigatures(text:string){
  let out=''
  for(let i=0;i<text.length;){
    const hit=LIGATURES.find(([sequence])=>text.startsWith(sequence,i))
    if(hit){out+=hit[1];i+=hit[0].length}
    else out+=text[i++]
  }
  return out
}

const attr=(style:string)=>style?` style="${style}"`:''
// Breite eines Tabstopps im Editor (EDITOR_TAB_WIDTH in MarkdownCanvasEditor.tsx).
const HEADING_TAB_WIDTH=32

// Ungültige Farben werden je Komponente verworfen, wie in der Leseansicht.
const validColor=(value:string)=>isCssColorValue(value)
// Klapppfeil-Abstand bei Farbe: 1½ Pfeilbreiten (Pfeilbox 6px + 1.5px Rahmen) links neben der äußersten Farbfläche, gemessen bis zur linken Kante der Pfeilbox.
const ARROW_LEFT=1.5*7.5+7.5

// --fg macht die Schriftfarbe für Links, Durchstreichungen und Kennungen verfügbar, wie der Editor sie dort übernimmt.
function colorStyle(color:ColorSpec|null){
  if(!color)return ''
  const foreground=validColor(color.foreground)?color.foreground:'',background=validColor(color.background)?color.background:''
  return [foreground&&`color:${foreground};--fg:${foreground}`,background&&`background-color:${background}`].filter(Boolean).join(';')
}

// Dauerfarbe um einen Block: Hintergrundfläche und Schriftfarbe gelten für alles darin, sofern der Inhalt keine eigene Farbe setzt.
function band(html:string,color:ColorSpec|null,className='band'){
  const background=color&&validColor(color.background)?color.background:''
  const foreground=color&&validColor(color.foreground)?color.foreground:''
  const style=[background&&`background-color:${background}`,foreground&&`color:${foreground}`].filter(Boolean).join(';')
  return style?`<div class="${className}"${attr(style)}>${html}</div>`:html
}

// Innerhalb einer Fußnote erbt nichts die Dauerfarbe; Hintergrund und Schrift kommen nur vom Kasten der Fußnote.
function paintColor(color:ColorSpec|null,mode:PaintMode):ColorSpec|null{
  return mode?null:color
}

function paintBlock(block:Block,mode:PaintMode):Block{
  if(!mode)return block
  return {...block,...('color' in block?{color:paintColor(block.color,mode)}:{}),...('colored' in block?{colored:paintColor(block.colored,mode)}:{}),...('band' in block?{band:paintColor(block.band,mode)}:{})} as Block
}

// Einrückung eines Absatzes in em: ein Tab entspricht 32px wie im Editor, bei 16px Schrift also 2em.
const indentEm=(indent:string)=>[...indent].reduce((sum,char)=>sum+(char==='\t'?2:.25),0)

// Farbe eines Callouts wie im Editor: Körper und Titel sind getönte Akzentfarbe, der Titel ist dunkler.
let colorProbe:CanvasRenderingContext2D|null=null
function rgbOf(value:string){
  if(!colorProbe&&typeof document!=='undefined')colorProbe=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  if(!colorProbe)return null
  colorProbe.clearRect(0,0,1,1);colorProbe.fillStyle=value;colorProbe.fillRect(0,0,1,1)
  const [r,g,b]=colorProbe.getImageData(0,0,1,1).data
  return [r,g,b]
}
const hexOf=(rgb:number[])=>`#${rgb.map(channel=>Math.round(channel).toString(16).padStart(2,'0')).join('')}`
const hexRgb=(hex:string)=>[1,3,5].map(index=>parseInt(hex.slice(index,index+2),16))
const darkerInk=(accent:string)=>`rgb(${hexRgb(accent).map(channel=>Math.min(255,Math.round(channel*.76))).join(',')})`

// frameInk: Schriftfarbe, aus der der Rahmen einer Kachel abgetönt wird ("" = Schrift des Themas, --ink).
function calloutLook(type:string,color:ColorSpec|null,frameInk='',solidNote=false){
  if(type==='tile'){
    // Kachel: keine Farbe, keine Fläche; Rahmen und Schrift in der Textfarbe, Hintergrund transparent (außer eigener Hintergrundfarbe).
    const ink=frameInk||'var(--ink)',background=color&&validColor(color.background)?color.background:''
    // Titelzeile in der Titelhintergrundfarbe; die Körperfläche kann eine Dauerfarbe des Körpers überschreiben (block.environment).
    return {accent:ink,fill:background||'transparent',title:background||'transparent',ink:color&&validColor(color.foreground)?color.foreground:ink,icon:ink}
  }
  const base=CALLOUT_STYLES[type]
  const background=color&&validColor(color.background)?color.background:''
  const foreground=color&&validColor(color.foreground)?color.foreground:''
  let accent=base.accent
  if(background){
    const rgb=rgbOf(background)
    if(rgb){
      const brightness=(rgb[0]*299+rgb[1]*587+rgb[2]*114)/1000,factor=brightness>145?.58:.48
      accent=hexOf(rgb.map(channel=>brightness>145?channel*factor:channel+(255-channel)*factor))
    }
  }
  // [!note] ohne eigene Farbe: Körper und Titel in der Standardfarbe voll, Schrift weiß (wie im Editor).
  if(solidNote&&type==='note'&&!background)return {accent,fill:accent,title:accent,ink:foreground||'#ffffff',icon:foreground||'#ffffff'}
  return {
    accent,
    // Ohne eigene Farbe deckend über Weiß gemischt, wie der Editor über der Fläche malt; sonst scheint eine Zeilenfarbe durch.
    fill:background||`color-mix(in srgb,${accent} 9.4%,white)`,
    title:background?`linear-gradient(${accent}28,${accent}28),${background}`:`color-mix(in srgb,${accent} 15.7%,white)`,
    ink:foreground||darkerInk(accent),
    icon:foreground||accent,
  }
}

function blockStyle(align:string,color:ColorSpec|null){
  return [align?`text-align:${align}`:'',colorStyle(color)].filter(Boolean).join(';')
}

// Badge für ignorierten Text hinter einer Endmarkierung.

function inlineHtml(nodes:Inline[],ctx:Ctx):string{
  return nodes.map(node=>{
    switch(node.kind){
      case 'text':return escapeHtml(ctx.view.ligatures?applyLigatures(node.text):node.text).replace(/\n/g,'<br>')
      case 'code':return `<code>${escapeHtml(node.text)}</code>`
      case 'image':return imageHtml(node,ctx)
      case 'wiki':{const local=ctx.links?.wiki(node.target);return local?`<a href="${escapeHtml(local)}" class="wiki-link internal-link">${escapeHtml(node.text)}</a>`:`<span class="wiki-link">${escapeHtml(node.text)}</span>`}
      case 'link':return linkHtml(node.href,inlineHtml(node.children,ctx),ctx)
      case 'color':{const style=colorStyle(node.color);const body=inlineHtml(node.children,ctx);return style?`<span class="color-mark" style="${style}">${body}</span>`:body}
      case 'math':ctx.math=true;return `<span class="math-inline">${formulaHtml(node.tex,false)}</span>`
      case 'format':return `<${node.tag}${node.tag==='em'&&ctx.view.italicMuted?' class="italic-muted"':''}>${inlineHtml(node.children,ctx)}</${node.tag}>`
    }
  }).join('')
}

// Folgezeilen eines Absatzes behalten ihre eigene Einrückung wie im Editor; sonst fällt sie beim Zusammenführen weg.
const indentedLines=(html:string)=>html.replace(/<br>([ \t]+)/g,(_,space:string)=>`<br><span class="line-indent" style="width:${indentEm(space)}em"></span>`)

function blocksHtml(blocks:Block[],ctx:Ctx):string{
  return blocks.map(block=>blockHtml(block,ctx)).join('')
}

function blockHtml(block:Block,ctx:Ctx):string{
  block=paintBlock(block,ctx.paint)
  switch(block.kind){
    case 'blank':return block.colored?`<div class="blank-line"${attr(colorStyle(block.colored))}></div>`:'<div class="blank-line"></div>'
    case 'math':ctx.math=true;return band(`<div class="math-display"${attr(colorStyle(block.color))}>${formulaHtml(block.tex,true)}</div>`,block.color)
    // Dauerfarbe: die Fläche um die Tabelle reicht 8px über und unter die Tabelle, wie im Editor.
    case 'table':return band(tableHtml(block,ctx),block.band?.persistent?block.band:null,'band band-table')
    case 'paragraph':{
      // Ein Bild ist ein Blockelement und folgt keiner Textausrichtung; [!a:center] vor einem einzelnen Bild gilt deshalb für das Bild selbst.
      const nodes=block.text.filter(node=>node.kind!=='text'||node.text.trim())
      const [only]=nodes
      const body=nodes.length===1&&only.kind==='image'&&!only.align&&['left','center','right'].includes(block.align)
        ?imageHtml(only,ctx,block.align)
        :indentedLines(inlineHtml(block.text,ctx))
      return `<p${attr([blockStyle(block.align,block.color),block.indent?`--indent:${indentEm(block.indent)}em`:''].filter(Boolean).join(';'))}>${body}</p>`
    }
    case 'heading':{
      const inner=inlineHtml(block.text,ctx)
      const id=headingId(plainText(inner),ctx)
      ctx.headings.push({level:block.level,text:plainText(inner),id})
      // Tabs nach der Markierung stehen wie im Editor auf 32-px-Tabstopps; nur die erste Zeile rückt ein.
      const tabIndent=block.tabs?`text-indent:${block.tabs*HEADING_TAB_WIDTH}px`:''
      return `<h${block.level} id="${id}"${attr([blockStyle(block.align,block.color),tabIndent].filter(Boolean).join(';'))}>${inner}</h${block.level}>`
    }
    // Die Linie nimmt wie im Editor die Vordergrundfarbe des Blocks, sonst die Standardtinte.
    case 'rule':{
      const foreground=block.color&&validColor(block.color.foreground)?block.color.foreground:''
      const hr=`<hr class="rule rule-${block.style}"${attr(foreground?`border-top-color:${foreground}`:'')}>`
      // Die Zeile hat die Höhe einer Textzeile wie im Editor; die Linie sitzt mittig, die Farbfläche füllt die ganze Zeile.
      const background=block.color&&validColor(block.color.background)?block.color.background:''
      return `<div class="rule-row${background?' band':''}"${attr(background?`background-color:${background}`:'')}>${hr}</div>`
    }
    case 'quote':return `<blockquote${attr(blockStyle(block.align,block.color))}>${blocksHtml(block.children,ctx)}</blockquote>`
    case 'list':return listHtml(block.items,ctx)
    // Codeblöcke färben nur ihren Rahmen und die Kopfzeile; eine Außenfläche würde über die Rahmenlinie hinausragen.
    // Mermaid-Diagramme werden als Text ausgegeben; das eingebettete Skript zeichnet sie beim Laden.
    case 'code':if(isMermaidLanguage(block.language)){ctx.mermaid=true;return `<div class="mermaid-diagram"${attr(colorStyle(block.color))}><div class="mermaid">${escapeHtml(block.source)}</div></div>`}return codeBlockHtml(block.source,block.language,ctx.view.codeFolding?block.marker:'',ctx.view.codeHighlighting,block.color,block.band,ctx.inCallout?undefined:ctx.slot)
    case 'callout':return band(calloutHtml(block,ctx),block.color)
    case 'footnote':return band(`<div class="footnote-slot">${footnoteHtml(block,ctx)}</div>`,block.band?.persistent?block.band:null)
    case 'columns':return columnsHtml(block,ctx)
  }
}

// Spalten nebeneinander im Raster; jede Spalte ist eine eigene Blockfolge. Die Trennlinien und der Umbruch auf schmalen Bildschirmen stehen im CSS.
function columnsHtml(block:Extract<Block,{kind:'columns'}>,ctx:Ctx):string{
  const outer=ctx.slot,count=block.columns.length
  // Die Lage wird am Kontext gesetzt statt kopiert, damit Flags wie math und mermaid aus den Spalten erhalten bleiben.
  const html=block.columns.map((column,index)=>{
    ctx.slot=index===0?undefined:index<count-1?'inside':'after'
    // Steht "[!col]" allein in seiner Zeile, beginnt die erste Spalte erst in der Zeile darunter (wie im Editor); die Kopfzeile selbst ist im Export nicht sichtbar.
    // Gilt für "[!colbreak]" genauso: steht die Markierung allein in ihrer Zeile, erzeugt sie in der neuen Spalte eine Leerzeile. marks[index] ist die Markierung dieser Spalte.
    const mark=block.marks[index],lead=mark&&mark.kind!=='end'&&mark.text===false?'<div class="blank-line"></div>':''
    return `<div class="md-column${block.rules[index]?' md-column-rule':''}">${lead}${blocksHtml(column,ctx)}</div>`
  }).join('')
  ctx.slot=outer
  // Mit Breiten: Pixel-Spuren stehen fest, Prozent-Spuren teilen die Restbreite nach Abzug der Pixel und der Zwischenräume (24px, wie im Editor). Spalten ohne Angabe (null) füllen den Rest (1fr). Der Teil steht in einer Variable, damit das Mobil-Layout (eine Spalte) weiter greift.
  const gaps=(count-1)*24,fixed=block.widths?.reduce((sum,width)=>width?.unit==='px'?sum+width.value:sum,0)??0
  const tracks=block.widths?`;--md-track:${block.widths.map(width=>!width?'minmax(0,1fr)':width.unit==='px'?`${width.value}px`:`minmax(0,calc((100% - ${fixed+gaps}px) * ${width.value/100}))`).join(' ')}`:''
  // "md-columns-forced": bei "[!col:!…]" bleibt das Raster auch auf schmalen Bildschirmen (überschreibt das Untereinander).
  // Steht "[!colend]" allein in seiner Zeile, bleibt diese Zeile nach den Spalten als Leerzeile erhalten (nicht auf 0 Höhe zusammengezogen).
  const last=block.marks[block.marks.length-1],end=last?.kind==='end'&&last.text===false?'<div class="blank-line"></div>':''
  return `<div class="md-columns${block.forced?' md-columns-forced':''}" style="--md-cols:${count}${tracks}">${html}</div>${end}`
}

// Klapppfeil in einer Spalte wie im Editor: mittlere Spalte rechts innen (Kante − 18px), letzte Spalte rechts außerhalb (Kante + 15px).
// inset ist der Abstand zwischen dem Bezugsrahmen des Pfeils (position:relative) und der Spaltenkante; +3px gleicht den Pfeil wie links aus.
function columnArrow(slot:Ctx['slot'],inset:number){
  return slot?`--arrow-left:calc(100% + ${inset+(slot==='inside'?-14:19)}px)`:''
}

// Fußnote als Klapprahmen ohne Kopfzeile: die hochgestellte Kennung "1)" steht vor dem Text des ersten Absatzes
// und bestimmt die Einrückung der übrigen Blöcke. Geklappt bleibt die erste Zeile sichtbar.
// Tabelle mit Ausrichtung je Spalte; Blockausrichtung und Einrückung der ersten Zeile bestimmen den Abstand links.
function tableHtml(block:Extract<Block,{kind:'table'}>,ctx:Ctx):string{
  // Farbpräfix vor der Tabelle wie im Editor: Tabellenfläche in der Hintergrundfarbe, Kopf wie der Callout-Titel, Text und Rahmen in der Textfarbe.
  const color=block.color&&!block.color.invalid?block.color:null,look=color?calloutLook('note',color):null
  const cell=(tag:'th'|'td',nodes:Inline[],row:number,column:number)=>{
    const override=block.cellColors[row]?.[column],own=override&&!override.invalid?colorStyle(override):''
    const fallback=look?(tag==='th'?`background:${look.title};`:'')+`color:${look.ink}`:''
    // Dezimalspalten werden im Export rechtsbündig gesetzt (ohne Komma-Ausrichtung).
    const align=block.columns[column]==='decimal'?'right':block.columns[column]
    const style=[align?`text-align:${align}`:'',look?`border-color:${look.ink}`:'',own||fallback].filter(Boolean).join(';')
    return `<${tag}${attr(style)}>${inlineHtml(nodes,ctx)}</${tag}>`
  }
  const indent=block.indent.replace(/\t/g,'    ').length
  const margin=block.align==='center'?'margin-left:auto;margin-right:auto':block.align==='right'?'margin-left:auto':indent?`margin-left:${indent}ch`:''
  return `<div class="table-wrap"${attr(margin)}><table${attr(look?`background-color:${look.fill}`:'')}><thead><tr>${block.head.map((nodes,column)=>cell('th',nodes,0,column)).join('')}</tr></thead><tbody>${block.rows.map((row,r)=>`<tr>${row.map((nodes,column)=>cell('td',nodes,r+1,column)).join('')}</tr>`).join('')}</tbody></table></div>`
}

function footnoteHtml(block:Extract<Block,{kind:'footnote'}>,ctx:Ctx):string{
  const label=footnoteLabelText(block.label)
  // Text beginnt 8px hinter der Kennung; Folgezeilen richten sich nach dieser Position.
  const indent=`calc(${(label.length*.55+.45).toFixed(2)}em + ${FOOTNOTE_GAP_PX}px)`
  // Eigene Hintergrundfarbe: die Fußnote ist ein Kasten in dieser Farbe; die Kante hat die Textfarbe wie im Editor.
  const boxed=Boolean(block.color&&validColor(block.color.background))
  // Ohne eigene Hintergrundfarbe bleibt der Kasten in der Standardfläche; die dauerhafte Farbe liegt nur außen.
  const frameColor=[colorStyle(block.color),boxed?'':'background-color:var(--surface)',block.color&&validColor(block.color.foreground)?`border-color:${block.color.foreground}`:''].filter(Boolean).join(';')
  // Klapppfeil links von der äußersten Farbfläche: Dauerfarbe (Band mit 16px Rand) vor der Box, sonst die Box selbst (1px Rahmen).
  const bandColored=Boolean(block.band?.persistent&&validColor(block.band.background))
  const arrowLeft=columnArrow(ctx.inCallout?undefined:ctx.slot,1)||(bandColored?`--arrow-left:${-(1+16+ARROW_LEFT)}px`:boxed?`--arrow-left:${-(1+ARROW_LEFT)}px`:'')
  const outerPaint=ctx.paint
  ctx.paint='box'
  const [first,...rest]=block.children
  // Kopf zum Klappen ist der sichtbare Pfeil; die kleine Kennung klappt ebenfalls, trägt aber kein aria-expanded.
  const labelHtml=`<sup class="footnote-label" role="button" tabindex="0" data-fold-head>${escapeHtml(label)}</sup>`
  // Die Kennung füllt die feste Breite --fn-indent; Umbrüche im Absatz (weich oder <br>) beginnen an der Textkante.
  const firstHtml=first?.kind==='paragraph'
    ?`<p class="footnote-first"${attr(blockStyle(first.align,paintColor(first.color,ctx.paint)))}><span class="footnote-lead">${labelHtml}</span>${inlineHtml(first.text,ctx)}</p>`
    :`<p class="footnote-first">${labelHtml}</p>${first?blocksHtml([first],ctx):''}`
  const html=`<div class="footnote" data-fold="+" style="--fn-indent:${indent}${arrowLeft?`;${arrowLeft}`:''}${frameColor?`;${frameColor}`:''}">`+
    `<div class="footnote-body">${firstHtml}${blocksHtml(rest,ctx)}</div>`+
    `<span class="chevron footnote-arrow" role="button" tabindex="0" aria-expanded="true"></span></div>`
  ctx.paint=outerPaint
  return html
}

function calloutHtml(block:Extract<Block,{kind:'callout'}>,ctx:Ctx):string{
  const meta=CALLOUT_STYLES[block.type]
  const collapsed=block.marker==='-'
  const look=calloutLook(block.type,block.titleColor,tileInkOf(block),true)
  // Einrückung wie bei Absätzen: immer ab der Textkante der Umgebung (--text-x, etwa im Listeneintrag) plus der eigenen Einrückung.
  // In einem Callout rückt die innere Box zusätzlich 22px ein, damit ihr Klapppfeil im Rahmen der äußeren Box bleibt (wie .callout-content .code-block/.footnote in der Vorlage).
  const nestedInset=ctx.inCallout?' + 22px':''
  // Klapppfeil: bei Dauerfarbe liegt das Band mit 16px Rand vor dem Einzug, bei gefärbtem Titel-Kasten direkt am Rahmen.
  const bandColored=Boolean(block.color&&validColor(block.color.background)),titleColored=Boolean(block.titleColor&&validColor(block.titleColor.background))
  // Innere Callouts: der Pfeil sitzt dicht links an der Box, innerhalb der 22px-Einrückung und damit innerhalb des äußeren Rahmens.
  const arrowLeft=ctx.inCallout?'--arrow-left:-14px':columnArrow(ctx.slot,1)||(bandColored?`--arrow-left:calc(${-(1+16+ARROW_LEFT)}px - var(--callout-indent))`:titleColored?`--arrow-left:${-(1+ARROW_LEFT)}px`:'')
  const vars=[`--callout-accent:${look.accent}`,`--callout-fill:${look.fill}`,`--callout-title:${look.title}`,`--callout-ink:${look.ink}`,`--callout-icon:${look.icon}`,block.shadow?'box-shadow:0 4px 14px rgba(0,0,0,.22)':'',`--callout-indent:calc(var(--text-x,0em) + ${indentEm(block.indent)}em${nestedInset})`,'margin-left:var(--callout-indent)',arrowLeft,block.environment&&validColor(block.environment.background)?`--callout-fill:${block.environment.background}`:'',
    // Kachel: Überschrift und Text in derselben Farbe (Textfarbe), nicht die Überschrift dunkler.
    block.type==='tile'?`color:${look.ink}`:'']
  const emptyTitle=block.title.every(node=>node.kind==='text'&&node.text==='')
  const titleHtml=emptyTitle?inlineHtml([{kind:'text',text:t(CALLOUT_LABELS[block.type]||block.type.replace(/[-_]/g,' ').replace(/\b\w/g,char=>char.toUpperCase())),span:block.span}],ctx):inlineHtml(block.title,ctx)
  return `<div class="callout${collapsed?' is-collapsed':''}" data-fold="${block.marker}" style="${vars.filter(Boolean).join(';')}">`+
    // Geklappt wird nur über den Pfeil, nicht über die Titelzeile.
    `<div class="callout-title"${attr(block.titleAlign?`text-align:${block.titleAlign}`:'')}>`+
    // Ohne Symbol entfällt die Symbolspalte, der Titel rückt an ihre Stelle.
    (()=>{const iconHtml=(block.icon&&calloutIconMarkup(block.icon,'currentColor'))||(block.icon&&!isCalloutIconName(block.icon)?escapeHtml(block.icon):meta.icon);return iconHtml?`<span class="callout-icon" aria-hidden="true">${iconHtml}</span>`:''})()+
    `<span class="callout-title-text">${titleHtml}</span>`+
    `<span class="chevron callout-arrow" role="button" tabindex="0" aria-expanded="${!collapsed}"></span></div>`+
    `<div class="callout-content">${blocksHtml(block.children,{...ctx,inCallout:true})}</div></div>`
}

// Farbe des Codeblocks wie im Editor: Einzelfarbe färbt Rahmen, Sprache und Kopfzeile; die Dauerfarbe liegt als Band außen um den Rahmen. Der Code selbst bleibt unverändert.
function codeBlockHtml(source:string,language:string,marker:''|'+'|'-',highlighting:boolean,color:ColorSpec|null,band:ColorSpec|null,slot:Ctx['slot']){
  const collapsed=marker==='-'
  const foreground=color&&validColor(color.foreground)?color.foreground:'',background=color&&validColor(color.background)?color.background:''
  const outer=band&&validColor(band.background)?band.background:''
  // Kopfzeile etwas dunkler als die Farbe, darunter ein innerer Rahmen in der Textfarbe um den Code.
  // Kopfzeile wie im Editor: Hintergrundfarbe mit leichtem Schatten (6% Schwarz darüber).
  const headStyle=[language&&background&&`background-color:color-mix(in srgb,${background} 94%,#000)`,foreground&&`color:${foreground}`].filter(Boolean).join(';')
  // Außenrahmen in der Textfarbe; die Hintergrundfarbe füllt den Rand innerhalb davon, der Code selbst bleibt in der Standardfarbe.
  const framed=foreground?' framed':''
  // Klapppfeil links von der äußersten Farbfläche: Band (1em Innenabstand plus Rahmen 1px, mit Rahmen zusätzlich 8px Innenabstand), Rahmen oder Kopfzeile.
  const edge=outer?(foreground?25:17):foreground?9:0
  // Bezugsrahmen des Pfeils ist die Kopfzeile: innerhalb von Rahmen (1px) und bei Einzelfarbe zusätzlich 8px Innenabstand.
  const arrowLeft=columnArrow(slot,foreground?9:1)||(outer||background?`--arrow-left:${-(edge+ARROW_LEFT)}px`:'')
  const frameStyle=[foreground&&`border-color:${foreground}`,foreground&&`--cb-fg:${foreground}`,foreground&&background&&`background-color:${background}`,arrowLeft].filter(Boolean).join(';')
  const block=`<div class="code-block${collapsed?' is-collapsed':''}${framed}" data-fold="${marker}"${attr(frameStyle)}>`+
    `<div class="code-head"${attr(headStyle)}>`+
    `<span class="code-lang">${escapeHtml(language||'code')}</span><span class="chevron code-arrow" role="button" tabindex="0" aria-expanded="${!collapsed}"></span></div>`+
    `<pre><code class="hljs">${highlighting?highlightCode(source,language):escapeHtml(source)}</code></pre></div>`
  return outer?`<div class="code-band${foreground?'':' plain'}"${attr(`background-color:${outer}`)}>${block}</div>`:block
}

function listHtml(items:ListItem[],ctx:Ctx):string{
  let out='',k=0
  while(k<items.length){
    const ordered=items[k].ordered,run:ListItem[]=[]
    while(k<items.length&&items[k].ordered===ordered)run.push(items[k++])
    const tag=ordered?'ol':'ul'
    const itemsHtml=run.map((item,index)=>{
      const cls=item.check!==null?' class="task"':ordered?' class="numbered"':''
      // Nummern selbst setzen: der Browser-Marker verschiebt den Text bei zweistelligen Zahlen.
      const number=ordered?`<span class="list-num">${run[0].start+index}${item.delimiter}</span>`:''
      // Aufzählungszeichen wie im Editor immer "•" und als eigene Spalte, damit Absätze am Textbeginn ausgerichtet werden können.
      const bullet=!ordered&&item.check===null?'<span class="list-bullet" aria-hidden="true">•</span>':''
      // "[-]" und "[+]" sind fest: das Kästchen zeigt den Zustand, lässt sich in HTML aber nicht anklicken (geändert wird im Text).
      const box=item.check!==null?`<input type="checkbox"${taskIsChecked(item.check)?' checked':''}${taskIsFixed(item.check)?' disabled':''}> `:''
      // Zeilenumbrüche im Eintrag beginnen wie der Text, nicht unter dem Aufzählungszeichen.
      const text=inlineHtml(item.text,ctx).replace(/<br>/g,'<br><span class="li-cont"></span>')
      return `<li${cls}${attr(blockStyle(item.align,paintColor(item.color,ctx.paint)))}>${number}${bullet}${box}${text}${blocksHtml(item.blocks,ctx)}</li>`
    }).join('')
    // Breite der Nummernspalte richtet sich nach der größten Nummer der Liste.
    const digits=String(run[0].start+run.length-1).length
    // Eingerückte oberste Einträge rücken die ganze Liste ein, wie Absätze mit Einrückung (Tab = 2em).
    const indent=run[0].indent?indentEm(run[0].indent):0
    const styles=[ordered?`--num-digits:${digits}`:'',indent?`margin-left:${indent}em`:''].filter(Boolean).join(';')
    out+=`<${tag}${styles?` style="${styles}"`:''}>${itemsHtml}</${tag}>`
  }
  return out
}

function imageHtml(node:Extract<Inline,{kind:'image'}>,ctx:Ctx,align=node.align){
  const style=[node.width?`width:${node.width}px`:'',node.height?`height:${node.height}px`:''].filter(Boolean).join(';')
  const extra=`${align?` class="img-${align}"`:''}${style?` style="${style}"`:''}`
  const resolved=resolveVaultImage(ctx.notePath,node.target)
  if(resolved){
    ctx.images.add(resolved)
    // Video und Audio: native Player. Im Export werden sie wie Bilder als Data-URI eingebettet (renderNoteDocument).
    const kind=mediaKindOf(resolved)
    if(kind==='video')return `<video data-vault-src="${escapeHtml(resolved)}" controls preload="metadata" playsinline aria-label="${escapeHtml(node.alt)}"${extra}></video>`
    if(kind==='audio')return `<audio data-vault-src="${escapeHtml(resolved)}" controls preload="metadata" aria-label="${escapeHtml(node.alt)}"${extra}></audio>`
    // PDF: eingebetteter Browser-Viewer. Ohne eigene Größe füllt er die Breite und ist etwa so hoch wie eine A4-Seite.
    if(kind==='document')return `<iframe data-vault-src="${escapeHtml(resolved)}" title="${escapeHtml(node.alt||resolved)}" class="export-document${align?` img-${align}`:''}" style="width:${node.width?`${node.width}px`:'100%'};height:${node.height?`${node.height}px`:'min(80vh,720px)'}"></iframe>`
    return `<img data-vault-src="${escapeHtml(resolved)}" alt="${escapeHtml(node.alt)}"${extra}>`
  }
  if(/^https?:/i.test(node.target))return `<img src="${escapeHtml(node.target)}" alt="${escapeHtml(node.alt)}"${extra}>`
  return `<span class="missing-image">${escapeHtml(node.alt||node.target)}</span>`
}

function linkHtml(href:string,labelHtml:string,ctx:Ctx){
  // Vorschau-Kacheln sind selbst Knöpfe; Links darin bleiben Text.
  if(ctx.preview)return labelHtml
  const target=href.trim()
  if(/^(https?:|mailto:)/i.test(target))return `<a href="${escapeHtml(target)}" target="_blank" rel="noopener">${labelHtml}</a>`
  const local=ctx.links?.href(target)
  if(local)return `<a href="${escapeHtml(local)}" class="internal-link">${labelHtml}</a>`
  // Sprunglink auf eine Überschrift: das Fragment wird wie die Überschrift in einen Anker übersetzt.
  if(target.startsWith('#')){
    const slug=headingSlug(safeDecode(target.slice(1)))
    if(slug)return `<a href="#${escapeHtml(slug)}" class="internal-link">${labelHtml}</a>`
  }
  return `<span class="internal-link">${labelHtml}</span>`
}

export function safeDecode(value:string){
  try{return decodeURIComponent(value)}catch{return value}
}

// Rendert den Körper einer Notiz aus dem gemeinsamen Blockbaum; Bilder werden gesammelt.
function renderNoteBody(note:{notePath:string;markdown:string;extended:ExtendedMarkdownOptions;ruleStyles:{equals:RuleStyle;hyphens:RuleStyle;asterisks:RuleStyle};view:ExportView},links?:LinkResolver,preview=false):{html:string;images:Set<string>;math:boolean;mermaid:boolean;headings:OutlineEntry[]}{
  const source=normalizeNbspArtifacts(separateAttachedMarkdownHeadings(note.markdown,note.extended))
  const blocks=parseNote(source,{
    extended:note.extended,
    ruleStyles:note.ruleStyles,
    isCssColor:isCssColorValue,
  })
  const ctx:Ctx={notePath:note.notePath,view:note.view,images:new Set<string>(),math:false,mermaid:false,paint:null,headings:[],slugs:new Map<string,number>(),links,preview}
  const html=blocksHtml(blocks,ctx)
  return {html,images:ctx.images,math:ctx.math,mermaid:ctx.mermaid,headings:ctx.headings}
}

// Gliederung als Linkliste: Einrückung relativ zur höchsten Überschriftenebene der Notiz.
function outlineHtml(headings:OutlineEntry[]){
  if(!headings.length)return ''
  const top=Math.min(...headings.map(heading=>heading.level))
  const items=headings.map(heading=>`<li style="--depth:${heading.level-top}"><a href="#${heading.id}">${escapeHtml(heading.text||t('Ohne Titel'))}</a></li>`).join('')
  return `<nav class="note-outline" aria-label="${t('Gliederung')}"><div class="note-outline-title">${t('Gliederung')}</div><ul>${items}</ul></nav>`
}

function resolveVaultImage(notePath:string,rawPath:string){
  const raw=rawPath.trim()
  if(!raw||/^(https?:|data:|javascript:)/i.test(raw))return null
  const parts=raw.startsWith('/')?raw.slice(1).split('/'):notePath.split('/').slice(0,-1).concat(raw.split('/'))
  const normalized:string[]=[]
  for(const part of parts){
    if(!part||part==='.')continue
    if(part==='..'){if(!normalized.length)return null;normalized.pop()}
    else normalized.push(part)
  }
  return normalized[0]==='.images'&&normalized.length>1?normalized.join('/'):null
}


export function safeFileName(title:string){
  return title.replace(/[\\/:*?"<>|]/g,'_').trim()||'Notiz'
}

function imageMime(path:string){
  const extension=path.split('.').pop()?.toLowerCase()||''
  if(extension==='jpg')return 'image/jpeg'
  if(extension==='svg')return 'image/svg+xml'
  return `image/${extension||'png'}`
}

// Lädt eine Datei der App und gibt sie als Data-URI zurück; null, wenn sie nicht geladen werden kann.
async function fetchDataUrl(url:string,fallbackMime:string){
  try{
    const response=await fetch(url)
    if(!response.ok)return null
    const blob=await response.blob()
    const typed=blob.type?blob:new Blob([blob],{type:fallbackMime})
    return await new Promise<string>((resolve,reject)=>{
      const reader=new FileReader()
      reader.onload=()=>resolve(String(reader.result))
      reader.onerror=()=>reject(reader.error)
      reader.readAsDataURL(typed)
    })
  }catch{
    return null
  }
}

// Übernimmt die @font-face-Regeln der App und bettet die Schriftdateien ein, damit die Datei ohne Server gleich aussieht.
export async function embeddedFontCss(){
  const rules:string[]=[]
  for(const sheet of Array.from(document.styleSheets)){
    let list:CSSRuleList
    try{list=sheet.cssRules}catch{continue}
    for(const rule of Array.from(list)){
      // KaTeX-Schriften kommen aus katexStylesheet, nur bei Bedarf.
      if(rule instanceof CSSFontFaceRule&&!rule.cssText.includes('KaTeX'))rules.push(rule.cssText)
    }
  }
  const converted=await Promise.all(rules.map(async text=>{
    let result=text
    for(const match of Array.from(text.matchAll(/url\((["']?)([^"')]+)\1\)/g))){
      const dataUrl=await fetchDataUrl(new URL(match[2],location.href).href,'font/woff2')
      if(dataUrl)result=result.replace(match[0],`url(${dataUrl})`)
    }
    return result
  }))
  return converted.join('\n')
}

// Schwebender Zurück-Button oben links; passt sich dem hellen und dunklen Modus an.
function backLinkHtml(href:string){
  return `<style>.achates-back{position:fixed;top:16px;left:16px;z-index:2147483000;display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border:1px solid rgba(27,32,48,.12);border-radius:999px;background:rgba(255,255,255,.88);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 4px 16px rgba(16,24,40,.12);color:#1b2030;font:600 14px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-decoration:none;transition:transform .15s ease,box-shadow .15s ease}.achates-back:hover{transform:translateY(-1px);box-shadow:0 8px 22px rgba(16,24,40,.18)}.achates-back:focus-visible{outline:2px solid #4a68e8;outline-offset:3px}@media (prefers-color-scheme:dark){.achates-back{border-color:rgba(255,255,255,.12);background:rgba(22,27,37,.88);color:#e6e9f2;box-shadow:0 4px 16px rgba(0,0,0,.4)}}@media print{.achates-back{display:none}}</style><script>if(window.top!==window.self)document.querySelector('.achates-back')?.remove()</script><a class="achates-back" href="${escapeHtml(href)}" title="${t('Zur Übersicht')}">← ${t('Übersicht')}</a>`
}

// HTML der Vorschau-Kachel im Lesemodus: derselbe Renderer wie der Export, ohne Links, mit Bildern über die App.
export function notePreviewHtml(note:{notePath:string;markdown:string;extended:ExtendedMarkdownOptions;ruleStyles:{equals:RuleStyle;hyphens:RuleStyle;asterisks:RuleStyle};view:ExportView}):string{
  const {html,images}=renderNoteBody(note,undefined,true)
  let body=html
  for(const path of images)body=body.split(`data-vault-src="${escapeHtml(path)}"`).join(`src="/api/image?path=${encodeURIComponent(path)}"`)
  return body
}

// Vollständiges HTML-Dokument einer Notiz; Links auf andere Notizen werden über links umgeschrieben.
// backHref: optionaler Link zurück zur Übersicht; er erscheint als schwebender Button oben links.
export async function renderNoteDocument(note:{title:string;notePath:string;markdown:string;extended:ExtendedMarkdownOptions;ruleStyles:{equals:RuleStyle;hyphens:RuleStyle;asterisks:RuleStyle};view:ExportView;backHref?:string;index?:IndexExport},links?:LinkResolver){
  // [!index]-Zeilen werden zur Liste: mit Links nur, wenn href sie liefert (Ordnerexport), sonst als Text.
  // Symbole der Callouts vorladen: der Export rendert synchron.
  await preloadCalloutIcons(note.markdown)
  const markdown=note.index?indexExportMarkdown(note.markdown,note.index.tree,{title:t('Inhalt'),emptyText:t('Keine passenden Seiten.'),href:note.index.href??(()=>null)}):note.markdown
  const {html:rendered,images,math,mermaid,headings}=renderNoteBody({...note,markdown},links)
  let body=rendered
  // Bilder, Videos und Audios werden eingebettet, damit die Datei ohne App funktioniert. Ohne Ergebnis bleibt der Verweis auf die App.
  for(const path of images){
    const url=`/api/image?path=${encodeURIComponent(path)}`
    const kind=mediaKindOf(path)
    const dataUrl=await fetchDataUrl(url,kind==='image'?imageMime(path):mediaMimeOf(path))
    body=body.split(`data-vault-src="${escapeHtml(path)}"`).join(`src="${dataUrl??url}"`)
  }
  // KaTeX-Regeln mit eingebetteten Schriften nur, wenn die Notiz Formeln enthält.
  const fontCss=await embeddedFontCss()+(math?`\n${await katexStylesheet()}`:'')
  // Mermaid-Skript nur, wenn die Notiz ein Diagramm enthält.
  const diagramScript=mermaid?await mermaidExportScript():''
  return exportDocument(note.title,fontCss,outlineHtml(headings),body,note.backHref?backLinkHtml(note.backHref):'',diagramScript)
}

// Exportiert die Notiz als eigenständige HTML-Datei und lädt sie herunter.
// Kein Popup und keine Navigation: der Download startet direkt über den Link mit download-Attribut.
export async function exportNoteAsHtml(note:{title:string;notePath:string;markdown:string;extended:ExtendedMarkdownOptions;ruleStyles:{equals:RuleStyle;hyphens:RuleStyle;asterisks:RuleStyle};view:ExportView;index?:IndexExport}){
  const html=await renderNoteDocument(note)
  const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=url
  link.download=`${safeFileName(note.title)}.html`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(()=>URL.revokeObjectURL(url),60_000)
}
