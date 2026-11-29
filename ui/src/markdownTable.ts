// Zeichnet Tabellen als Raster auf den Canvas. Die Zelle mit dem Cursor zeigt ihren Quelltext, alle anderen ihren Inhalt.
// Spaltenbreiten richten sich nur nach dem gerenderten Inhalt, damit das Raster beim Tippen nicht springt.
import type {Block, Inline} from './markdownBlocks'
import {isTableDelimiter, isTableLineAt, tableSegments} from './markdownBlocks'
import {KEEP_COLOR} from './markdownMarkers'

type TableBlock=Extract<Block,{kind:'table'}>
type TableTheme={ink:string;linkInk:string;surface:string;border:string;headSurface:string;selection:string;dark:boolean}
type TableLine={start:number;text:string}
type TableChar={from:number;to:number;x:number;y:number;width:number;height:number;value:string}
// Klickzone: x-Bereich [left,right) mit den Zeichen, die ein Klick darin trifft (Zelle samt ihrer Linien).
type TableZone={left:number;right:number;chars:TableChar[]}
type TableRow={top:number;height:number;offsets:Array<{offset:number;x:number;y:number}>;chars:TableChar[];zones?:TableZone[]}
// Geometrie für Handles und Auswahl (Canvas-Koordinaten); activeRow/activeColumn: Zelle des Cursors, -1 wenn keine.
export type TableGrid={rowTops:number[];rowHeights:number[];colLefts:number[];widths:number[];tableX:number;tableRight:number;activeRow:number;activeColumn:number;blockStart:number;blockEnd:number;selection:string}
export type TableLayout={height:number;rows:TableRow[];grid:TableGrid;paint:(ctx:CanvasRenderingContext2D)=>void}
// Farbpräfix vor der Tabelle: Tabellenfläche, Kopffläche (abgedunkelt), Kopftext und Text der übrigen Zellen.
// Ohne Hintergrund (transparent oder nur Vordergrund) fehlen die Flächen; die Textfarbe gilt trotzdem.
export type TablePalette={background?:string;headFill?:string;headInk?:string;ink?:string}
type TableOptions={x:number;y:number;width:number;active:number|null;selection:[number,number];theme:TableTheme;palette?:TablePalette|null;cellRect?:{r1:number;c1:number;r2:number;c2:number}|null}

export const TABLE_LINE_HEIGHT=21
// Text vor der ersten "|" der Kopfzeile (Absatz-Marker wie [!a:right]) steht links neben der Titelzeile, ohne das Raster zu verschieben;
// er ist nur sichtbar, solange der Cursor dort steht.
const PREFIX_GAP=6
// Spaltenbreite mindestens so groß wie Griff und Menüknopf (Griff 16px, 8px links und 26px rechts der Spaltenmitte).
const COLUMN_HANDLE_MIN=52
// Kopfzeile beim Bearbeiten des Präfixes: transparent, gerade noch zu erkennen.
const HIDDEN_HEAD_ALPHA=.15
const FONT_SIZE=15,PAD_X=9,PAD_Y=7,MIN_COLUMN=24
// Jede Zelle ist 4px breiter als ihr Inhalt, damit die Spalte beim Bearbeiten nicht springt.
const CELL_GROWTH=4
const SANS='system-ui, sans-serif',MONO='ui-monospace, SFMono-Regular, Menlo, monospace'
const PLAIN:RunStyle={}
const FORMAT_STYLE:Record<string,RunStyle>={strong:{bold:true},em:{italic:true},del:{strike:true},sub:{sub:true},sup:{sup:true}}

type RunStyle={bold?:boolean;italic?:boolean;strike?:boolean;underline?:boolean;code?:boolean;sub?:boolean;sup?:boolean;color?:string;background?:string}
type Run={text:string;style:RunStyle}
// from: Position des Zeichens im Quelltext; nur Tokens des Quelltextes haben sie.
type Token={text:string;style:RunStyle;width:number;space:boolean;from?:number}
type Item={token:Token;x:number}
type CellLine={items:Item[];width:number}
type Cell={lines:CellLine[];raw:boolean;from:number;to:number;exists:boolean}
// Zeichnen eines Textstücks; clip: Beschneidung auf die Zelle (Quelltext der aktiven Zelle wird horizontal gescrollt).
type Clip={x:number;y:number;w:number;h:number}
type Draw={text:string;style:RunStyle;x:number;y:number;width:number;clip?:Clip;alpha?:number;ink?:string}

// Farbe, die der Canvas setzen kann; "*" (KEEP_COLOR) wird ignoriert (der Canvas behielte sonst die alte Farbe).
const usableColor=(value?:string)=>value&&value!==KEEP_COLOR?value:undefined

function runsOf(nodes:Inline[],style:RunStyle,theme:TableTheme):Run[]{
  return nodes.flatMap((node):Run[]=>{
    switch(node.kind){
      case 'text':return [{text:node.text,style}]
      case 'code':case 'math':return [{text:node.kind==='code'?node.text:node.tex,style:{...style,code:true}}]
      case 'image':return [{text:node.alt,style}]
      case 'wiki':return [{text:node.text,style:{...style,color:theme.linkInk}}]
      case 'link':return runsOf(node.children,{...style,color:theme.linkInk,underline:true},theme)
      case 'color':return runsOf(node.children,node.color.invalid?style:{...style,color:usableColor(node.color.foreground)??style.color,background:node.color.background===KEEP_COLOR?style.background:usableColor(node.color.background)},theme)
      case 'format':return runsOf(node.children,{...style,...FORMAT_STYLE[node.tag]},theme)
    }
  })
}

function fontOf(style:RunStyle,size:number){
  const px=style.sub||style.sup?size*.8:size
  return `${style.italic?'italic ':''}${style.bold?700:400} ${px}px ${style.code?MONO:SANS}`
}

/** Raster der Tabelle für die Zeilen des Blocks (Kopf, Trennzeile, Zeilen); Positionen gelten für den Canvas. */
export function layoutTable(ctx:CanvasRenderingContext2D,block:TableBlock,lines:TableLine[],options:TableOptions):TableLayout{
  const {x:baseX,y:top,width:available,active,selection,theme,palette=null}=options
  const columns=block.columns.length,grid=[block.head,...block.rows]
  // Zellenfarbe "[!C:fg:bg]" gilt nur für ihre Zelle; ungültige Farben werden verworfen.
  const cellColor=(row:number,column:number)=>{const color=block.cellColors[row]?.[column];return color&&!color.invalid?color:null}
  // Zeilenindex im Quelltext zur Rasterzeile: 0 = Kopf, danach Zeilen ab Quelltextzeile 2 (Zeile 1 ist die Trennzeile).
  const sourceLine=(row:number)=>row===0?0:row+1
  const measure=(text:string,style:RunStyle)=>{ctx.font=fontOf(style,FONT_SIZE);return ctx.measureText(text).width}
  const renderedTokens=(nodes:Inline[],style:RunStyle):Token[]=>runsOf(nodes,style,theme).flatMap(run=>(run.text.match(/\s+|\S+/g)||[]).map(text=>({text,style:run.style,width:measure(text,run.style),space:/^\s/.test(text)})))
  const rawTokens=(text:string,from:number):Token[]=>[...text.matchAll(/\s+|\S+/g)].map(match=>({text:match[0],style:PLAIN,width:measure(match[0],PLAIN),space:/^\s/.test(match[0]),from:from+match.index!}))
  const sum=(tokens:Token[])=>tokens.reduce((total,token)=>total+token.width,0)
  // Breite vor dem ersten Komma einer Zelle (ohne Komma: die ganze Zelle); daran richtet sich die Dezimalausrichtung.
  const integerWidth=(tokens:Token[])=>{let width=0;for(const token of tokens){const at=token.text.indexOf(',');if(at>=0)return width+measure(token.text.slice(0,at),token.style);width+=token.width}return width}
  const longestWord=(tokens:Token[])=>Math.max(0,...tokens.filter(token=>!token.space).map(token=>token.width))

  // Aktive Zelle: Zeile mit dem Cursor (nicht die Trennzeile) und Spalte, deren Segment den Cursor enthält.
  let activeLine=-1,activeColumn=-1
  if(active!==null){
    const found=lines.findIndex((line,index)=>index!==1&&active>=line.start&&active<=line.start+line.text.length)
    if(found>=0){
      const segments=tableSegments(lines[found].text,lines[found].start)
      let column=0
      segments.forEach((segment,index)=>{if(segment.from-1<active)column=index})
      activeLine=found
      activeColumn=Math.min(column,columns-1)
    }
  }

  // Text vor der ersten "|" der Kopfzeile: eigene Zeile über dem Raster.
  const headSegments=lines[0]?tableSegments(lines[0].text,lines[0].start):[]
  const pipe0=headSegments.length?headSegments[0].from-1:lines[0]?.start??0
  const prefixText=lines[0]?lines[0].text.slice(0,pipe0-lines[0].start):''
  // Die Position direkt vor der ersten "|" gehört noch zum Präfix (tableCellAt rechnet sie ebenso).
  // Nur mit Text vor der ersten "|" gibt es einen Präfix; ohne ihn ist die Position am Zeilenanfang die erste Zelle.
  const inPreamble=active!==null&&activeLine===0&&pipe0>lines[0].start&&active<=pipe0
  if(inPreamble){activeLine=-1;activeColumn=-1}
  // Während der Präfix bearbeitet wird, ist die Kopfzeile fast transparent (Positionen bleiben), der Präfix darf sie überschreiben.
  const fadeHead=inPreamble
  const headAlphaOf=(rowIndex:number)=>fadeHead&&rowIndex===0?HIDDEN_HEAD_ALPHA:1

  // Gerenderter Inhalt je Zelle; die Breiten richten sich danach und zusätzlich nach dem Quelltext der aktiven Zelle,
  // damit er in die Spalte passt. Die Spalte bleibt für alle Zeilen gleich breit.
  const rendered=grid.map((row,rowIndex)=>row.map(cell=>renderedTokens(cell,rowIndex===0?{bold:true}:PLAIN)))
  // Breiten und Zeilenhöhen richten sich nur nach dem gerenderten Inhalt; der Quelltext der aktiven Zelle ändert die Geometrie nicht.
  const measured=rendered
  // Dezimalspalten: alle Kommas stehen untereinander, also zählt der längste Teil vor dem Komma plus der längste Rest.
  const integers=Array.from({length:columns},(_,column)=>block.columns[column]==='decimal'?Math.max(0,...measured.map(row=>integerWidth(row[column]))):0)
  const natural=Array.from({length:columns},(_,column)=>Math.max(MIN_COLUMN,...measured.map(row=>(block.columns[column]==='decimal'?integers[column]+sum(row[column])-integerWidth(row[column]):sum(row[column]))+PAD_X*2+CELL_GROWTH)))
  const longest=Array.from({length:columns},(_,column)=>Math.max(MIN_COLUMN,...measured.map(row=>longestWord(row[column])+PAD_X*2+CELL_GROWTH)))
  // Schmale Spalten: zuerst das längste Wort jeder Spalte sichern, den Rest anteilig nach dem Inhalt verteilen.
  const fit=Math.max(MIN_COLUMN*columns,available-1),total=natural.reduce((a,b)=>a+b,0),longestTotal=longest.reduce((a,b)=>a+b,0)
  const extra=natural.map((width,column)=>width-longest[column]),extraTotal=extra.reduce((a,b)=>a+b,0)
  const fitted=total<=fit?natural:longestTotal>=fit?longest.map(width=>width*fit/longestTotal):longest.map((width,column)=>width+extra[column]*(fit-longestTotal)/extraTotal)
  // Blocksatz: die Spalten werden auf die volle Breite gestreckt.
  const fittedTotal=fitted.reduce((a,b)=>a+b,0)
  // Jede Spalte bleibt mindestens so breit wie ihr Griff mit Menüknopf (kann bei sehr schmalem Platz über den Rand hinausgehen).
  const widths=(block.align==='justify'&&fittedTotal<fit?fitted.map(width=>width*fit/fittedTotal):fitted).map(width=>Math.max(width,COLUMN_HANDLE_MIN))
  const tableWidth=widths.reduce((a,b)=>a+b,0)+1
  // Blockausrichtung: die Tabelle wird im verfügbaren Raum zentriert bzw. rechtsbündig gesetzt.
  const slack=Math.max(0,available-tableWidth),tableX=baseX+(block.align==='center'?slack/2:block.align==='right'?slack:0),tableRight=tableX+tableWidth
  const colLefts=widths.map((_,column)=>tableX+widths.slice(0,column).reduce((a,b)=>a+b,0))

  const cells:Cell[][]=grid.map((_row,rowIndex)=>{
    const line=lines[sourceLine(rowIndex)],segments=line?tableSegments(line.text,line.start):[]
    return Array.from({length:columns},(_,column)=>{
      const inner=widths[column]-PAD_X*2,align=block.columns[column],segment=segments[column]
      if(segment&&sourceLine(rowIndex)===activeLine&&column===activeColumn){
        // Quelltext der aktiven Zelle in einer Zeile; horizontal so verschoben, dass der Cursor sichtbar bleibt.
        const single=cellLines(rawTokens(line.text.slice(segment.from-line.start,segment.to-line.start),segment.from),Number.MAX_SAFE_INTEGER,true,'left')[0]
        let caretX=single.width
        if(active!==null)for(const item of single.items){const token=item.token;if(token.from!==undefined&&active>=token.from&&active<=token.from+token.text.length){caretX=item.x+measure(token.text.slice(0,active-token.from),PLAIN);break}}
        // Erst scrollen, wenn der Cursor die Zelleninnenbreite verlässt; der Platz bis zur Zellgrenze reicht sonst schon.
        const scroll=Math.max(0,caretX-inner)
        return {lines:[{items:single.items.map(item=>({...item,x:item.x-scroll})),width:single.width-scroll}],raw:true,from:segment.from,to:segment.to,exists:true}
      }
      const end=line?line.start+line.text.length:0
      return {lines:cellLines(rendered[rowIndex][column],inner,false,align,integers[column]),raw:false,from:segment?segment.from:end,to:segment?segment.to:end,exists:Boolean(segment)}
    })
  })
  // decimal: Zelle so verschieben, dass ihr Komma auf der Spaltenlinie "decimal" liegt (nicht weiter als die Zellenbreite erlaubt).
  function cellLines(tokens:Token[],inner:number,keepSpaces:boolean,align:string,decimal=0):CellLine[]{
    const out:CellLine[]=[];let items:Item[]=[],cursor=0
    const flush=()=>{let end=items.length;while(end>0&&items[end-1].token.space)end--;out.push({items,width:end?items[end-1].x+items[end-1].token.width:0});items=[];cursor=0}
    for(const token of tokens){
      if(token.space){if(keepSpaces||items.length){items.push({token,x:cursor});cursor+=token.width}continue}
      if(cursor+token.width>inner&&items.some(item=>!item.token.space))flush()
      if(token.width<=inner){items.push({token,x:cursor});cursor+=token.width;continue}
      // Wort breiter als die Zelle: zeichenweise umbrechen.
      let offset=0
      for(const character of Array.from(token.text)){
        const width=measure(character,token.style)
        if(cursor+width>inner&&items.length)flush()
        items.push({token:{text:character,style:token.style,width,space:false,from:token.from===undefined?undefined:token.from+offset},x:cursor})
        cursor+=width;offset+=character.length
      }
    }
    flush()
    // Ausrichtung der Zeile innerhalb der Zelle.
    const decimalShift=Math.max(0,decimal-integerWidth(tokens))
    return out.map(line=>{const shift=align==='center'?Math.max(0,(inner-line.width)/2):align==='right'?Math.max(0,inner-line.width):align==='decimal'?Math.min(decimalShift,Math.max(0,inner-line.width)):0;return {items:line.items.map(item=>({...item,x:item.x+shift})),width:line.width}})
  }

  // Textfarbe einer Zelle: eigene Zellenfarbe, sonst Präfixtext (Kopf: Kopftext); ohne Präfix die Standardfarbe.
  const inkOf=(row:number,column:number)=>usableColor(cellColor(row,column)?.foreground)||(palette?(row===0?palette.headInk:palette.ink):undefined)

  const rowTops=[top]
  const rowHeights=rendered.map(row=>Math.max(1,...row.map((tokens,c)=>cellLines(tokens,widths[c]-PAD_X*2,false,block.columns[c],integers[c]).length))*TABLE_LINE_HEIGHT+PAD_Y*2)
  rowHeights.forEach(height=>rowTops.push(rowTops[rowTops.length-1]+height))
  const height=rowTops[rowTops.length-1]-top+1
  const baselineOf=(row:number,line:number)=>rowTops[row]+PAD_Y+line*TABLE_LINE_HEIGHT+TABLE_LINE_HEIGHT*.72

  // Zeichen, Positionen und Textstücke je Rasterzeile.
  const offsets=lines.map(()=>new Map<number,{x:number;y:number}>())
  const draws:Draw[]=[]
  let prefixDraw:Draw|undefined
  // Beschneidung der Zelle im Quelltext (aktive Zelle) mit ihrer Zeile; die Textauswahl dieser Zeile wird ebenso beschnitten.
  let rawClip:{line:number;clip:Clip}|undefined
  // Rechte Kante des Präfixtextes (Klickzone links davon gehört dem Präfix).
  let prefixEnd=tableX
  if(prefixText){
    // Präfix rechts an den Tabellenrand gesetzt, auf der Höhe der Titelzeile; das Pipe endet genau am Rand.
    // Reicht der Platz links der Tabelle nicht, beginnt der Präfix am linken Textrand (nie negativ).
    const shown=prefixText.replace(/\t/g,'    '),width=measure(shown,PLAIN),prefixX=Math.max(baseX,tableX-PREFIX_GAP-width),titleY=baselineOf(0,0)
    // Positionen des Textes vor der ersten "|": Zeichen links vom Pipe, das Pipe selbst am Ende des Textes.
    for(let o=lines[0].start;o<=pipe0;o++)offsets[0].set(o,{x:prefixX+measure(prefixText.slice(0,o-lines[0].start).replace(/\t/g,'    '),PLAIN),y:titleY})
    prefixEnd=prefixX+width
    if(inPreamble)prefixDraw={text:shown,style:PLAIN,x:prefixX,y:titleY,width}
  }
  cells.forEach((row,rowIndex)=>{
    const lineIndex=sourceLine(rowIndex),source=lines[lineIndex]
    if(!source)return
    row.forEach((cell,column)=>{
      if(!cell.exists)return
      const left=colLefts[column]+PAD_X
      const clip=cell.raw?{x:colLefts[column],y:rowTops[rowIndex],w:widths[column],h:rowHeights[rowIndex]}:undefined
      if(clip)rawClip={line:lineIndex,clip}
      cell.lines.forEach((line,lineNumber)=>{
        const y=baselineOf(rowIndex,lineNumber)
        for(const item of line.items){
          const x=left+item.x
          draws.push({text:item.token.text,style:item.token.style,x,y,width:item.token.width,clip,alpha:headAlphaOf(rowIndex),ink:inkOf(rowIndex,column)})
          if(item.token.from===undefined)continue
          for(let k=0;k<item.token.text.length;k++)offsets[lineIndex].set(item.token.from+k,{x:x+measure(item.token.text.slice(0,k),PLAIN),y})
        }
      })
      if(cell.raw){
        const last=cell.lines[cell.lines.length-1],end=last.items.length?last.items[last.items.length-1]:undefined
        offsets[lineIndex].set(cell.to,{x:end?left+end.x+end.token.width:left,y:baselineOf(rowIndex,cell.lines.length-1)})
        if(cell.from===cell.to)offsets[lineIndex].set(cell.from,{x:left,y:baselineOf(rowIndex,0)})
      }else{
        // Gerenderte Zelle: ein Klick öffnet sie als Quelltext.
        // Klickziele verteilen sich über den Inhalt der Zelle (ohne Leerraum und Pipe); Positionen davor oder danach liegen am Rand des Inhalts.
        const raw=source.text.slice(cell.from-source.start,cell.to-source.start)
        const contentStart=raw.trim()?cell.from+(raw.length-raw.trimStart().length):cell.from+(raw.length>=2?1:0)
        const contentEnd=raw.trim()?cell.to-(raw.length-raw.trimEnd().length):contentStart
        const span=contentEnd-contentStart,innerWidth=widths[column]-PAD_X*2
        for(let o=cell.from;o<=cell.to;o++){const t=span>0?Math.min(1,Math.max(0,(o-contentStart)/span)):0;offsets[lineIndex].set(o,{x:left+innerWidth*t,y:baselineOf(rowIndex,0)})}
      }
    })
  })
  // Der Präfix liegt über der (transparenten) Kopfzeile.
  if(prefixDraw)draws.push(prefixDraw)

  // Auswahl: Ein Zellenrechteck (Maus oder Tastatur) markiert genau seine Zellen. Reicht eine Textauswahl über die
  // Tabellengrenze, ist die ganze Tabelle markiert; Text innerhalb einer Zelle bleibt Textauswahl.
  const blockStart=lines[0].start,blockEnd=lines[lines.length-1].start+lines[lines.length-1].text.length
  const [selStart,selEnd]=selection
  const selected:Array<[number,number]>=[]
  let multiSelection=false
  if(options.cellRect){
    const {r1,c1,r2,c2}=options.cellRect
    multiSelection=true
    for(let g=r1;g<=r2;g++)for(let c=c1;c<=c2;c++)if(cells[g]?.[c])selected.push([g,c])
  }else if(selStart<selEnd&&selStart<blockEnd&&selEnd>blockStart&&(selStart<blockStart||selEnd>blockEnd)){
    multiSelection=true
    cells.forEach((row,g)=>row.forEach((_,c)=>selected.push([g,c])))
  }
  const geometry:TableGrid={rowTops,rowHeights,colLefts,widths,tableX,tableRight,activeRow:activeLine<0||activeLine===1?-1:activeLine===0?0:activeLine-1,activeColumn:activeLine<0?-1:activeColumn,blockStart,blockEnd,selection:theme.selection}

  // Trennzeile: nicht sichtbar und keine Cursorstation; ihre Zeichen bekommen keine Position.
  const rows:TableRow[]=lines.map((line,index)=>{
    const rowIndex=index===1?0:index===0?0:index-1,isDelimiter=index===1
    // Die Kopfzeile reicht mit ihrer Box bis zur Vorzeile, damit Klicks dort die Pipe-Positionen treffen.
    const top=isDelimiter?rowTops[1]:rowTops[rowIndex],rowHeight=isDelimiter?0:rowHeights[rowIndex]
    const known=[...offsets[index].keys()],firstKnown=known.length?Math.min(...known):line.start+line.text.length
    const fallbackY=top+PAD_Y+TABLE_LINE_HEIGHT*.72
    // Positionen ohne Zelle (Trennstellen, Einrückung, Zeilenende): links vom Raster bzw. rechts davon.
    for(let o=line.start;o<=line.start+line.text.length;o++){
      if(!offsets[index].has(o))offsets[index].set(o,{x:o<firstKnown?tableX:tableRight,y:fallbackY})
    }
    const positions=[...offsets[index].entries()].sort((a,b)=>a[0]-b[0]).map(([offset,p])=>({offset,x:p.x,y:p.y}))
    const chars:TableChar[]=[]
    for(let o=line.start;o<line.start+line.text.length;o++){
      const p=offsets[index].get(o)!,next=offsets[index].get(o+1)
      chars.push({from:o,to:o+1,x:p.x,y:p.y,width:next&&next.y===p.y?Math.max(0,next.x-p.x):0,height:TABLE_LINE_HEIGHT,value:line.text[o-line.start]})
    }
    // Klickzonen je Spalte samt Linien: die Linie zwischen zwei Spalten gehört zur linken Zelle, der Bereich links der Tabelle zur ersten.
    // Die Pipe vor der ersten Zelle gehört nur dann zum Präfix, wenn er Text hat; sonst liegt sie in der ersten Spalte.
    let zones:TableZone[]|undefined
    if(!isDelimiter){
      zones=[]
      // Liegt der Präfix über dem Tabellenrand (Tabelle am linken Rand), endet seine Zone am Tabellenrand: Klicks in der ersten Spalte gehören sonst dem Präfix.
      const prefixZoneEnd=Math.min(prefixEnd,tableX)
      if(index===0&&prefixText)zones.push({left:-Infinity,right:prefixZoneEnd,chars:chars.filter(char=>char.from<=pipe0)})
      cells[rowIndex].forEach((cell,column)=>{
        if(!cell.exists)return
        const left=column===0?(index===0&&prefixText?prefixZoneEnd:-Infinity):colLefts[column]
        const right=column===columns-1?Infinity:colLefts[column+1]
        zones!.push({left,right,chars:chars.filter(char=>char.from>=cell.from&&char.from<=cell.to)})
      })
    }
    return {top,height:rowHeight,offsets:positions,chars,zones}
  })

  const paint=(ctx:CanvasRenderingContext2D)=>{
    ctx.save()
    ctx.textBaseline='alphabetic'
    ctx.textAlign='left'
    // Kopfzeile (Hintergrund, Linien, Markierung, Text) mit headAlphaOf, der Tabellenkörper voll deckend.
    const gridBottom=rowTops[rowTops.length-1]
    const strokeGrid=(horizontal:number[],from:number,to:number)=>{
      ctx.beginPath()
      horizontal.forEach(rowTop=>{const y=Math.floor(rowTop)+.5;ctx.moveTo(tableX,y);ctx.lineTo(tableRight,y)})
      colLefts.forEach(left=>{const x=Math.floor(left)+.5;ctx.moveTo(x,from);ctx.lineTo(x,to)})
      ctx.moveTo(tableRight-.5,from);ctx.lineTo(tableRight-.5,to)
      ctx.stroke()
    }
    ctx.lineWidth=1
    // Farbpräfix: die Tabellenfläche hat die Präfixhintergrundfarbe, die Kopfzeile darüber die abgedunkelte Titelfläche.
    if(palette?.background){ctx.fillStyle=palette.background;ctx.fillRect(tableX,rowTops[0],tableWidth,gridBottom-rowTops[0])}
    ctx.globalAlpha=headAlphaOf(0)
    ctx.fillStyle=palette?.headFill??theme.headSurface;ctx.fillRect(tableX,rowTops[0],tableWidth,rowHeights[0])
    // Zellenfarben füllen nur ihre Zelle, einschließlich Innenabstand.
    grid.forEach((row,g)=>row.forEach((_,c)=>{const fill=usableColor(cellColor(g,c)?.background);if(!fill)return;ctx.globalAlpha=headAlphaOf(g);ctx.fillStyle=fill;ctx.fillRect(colLefts[c],rowTops[g],widths[c],rowHeights[g])}))
    ctx.globalAlpha=headAlphaOf(0)
    ctx.strokeStyle=palette?.ink??theme.border
    strokeGrid([rowTops[0],rowTops[1]],rowTops[0],rowTops[1])
    ctx.globalAlpha=1
    // Rahmen des Tabellenkörpers in der Präfixtextfarbe.
    ctx.strokeStyle=palette?.ink??theme.border
    strokeGrid(rowTops.slice(2),rowTops[1],gridBottom)
    // Markierte Zellen (Spalten oder ganze Tabelle), sonst Markierung der Zeichen innerhalb der Textauswahl.
    ctx.fillStyle=theme.selection
    for(const [g,c] of selected){ctx.globalAlpha=headAlphaOf(g);ctx.fillRect(colLefts[c],rowTops[g],widths[c],rowHeights[g])}
    ctx.globalAlpha=1
    const [selectionStart,selectionEnd]=selection
    if(selectionStart<selectionEnd&&!multiSelection){
      rows.forEach((row,index)=>{
        // Gescrollter Quelltext der aktiven Zelle bleibt in ihrer Zelle, auch seine Markierung.
        const clip=rawClip?.line===index?rawClip.clip:null
        if(clip){ctx.save();ctx.beginPath();ctx.rect(clip.x,clip.y,clip.w,clip.h);ctx.clip()}
        for(const char of row.chars)if(char.width&&char.from>=selectionStart&&char.to<=selectionEnd)ctx.fillRect(char.x,char.y-TABLE_LINE_HEIGHT*.72,char.width,TABLE_LINE_HEIGHT)
        if(clip)ctx.restore()
      })
    }
    for(const draw of draws){
      if(draw.clip){ctx.save();ctx.beginPath();ctx.rect(draw.clip.x,draw.clip.y,draw.clip.w,draw.clip.h);ctx.clip()}
      ctx.globalAlpha=draw.alpha??1
      const style=draw.style
      ctx.font=fontOf(style,FONT_SIZE)
      if(style.code){ctx.fillStyle=theme.dark?'rgba(150,165,190,.18)':'rgba(90,105,130,.12)';ctx.fillRect(draw.x,draw.y-TABLE_LINE_HEIGHT*.72+3,draw.width,TABLE_LINE_HEIGHT-6)}
      // Inline-Hintergrund "++(fg:bg)…++" füllt das Textstück vor dem Text.
      if(style.background){ctx.fillStyle=style.background;ctx.fillRect(draw.x,draw.y-TABLE_LINE_HEIGHT*.72,draw.width,TABLE_LINE_HEIGHT)}
      ctx.fillStyle=style.color||draw.ink||theme.ink
      const baseline=draw.y+(style.sup?-4:style.sub?3:0)
      ctx.fillText(draw.text,draw.x,baseline)
      if(style.strike)ctx.fillRect(draw.x,baseline-FONT_SIZE*.3,draw.width,1)
      if(style.underline)ctx.fillRect(draw.x,baseline+2,draw.width,1)
      if(draw.clip)ctx.restore()
    }
    ctx.restore()
  }
  return {height,rows,grid:geometry,paint}
}

/** Ziel des Cursors bei Pfeil auf/ab in einer Tabelle: gleiche Spalte, gleiche Stelle in der Zelle. Die Trennzeile wird übersprungen. Null außerhalb der Tabelle. */
export function tableVerticalTarget(source:string,caret:number,direction:-1|1):number|null{
  const lines:Array<{start:number;text:string}>=[];let start=0
  for(const text of source.split('\n')){lines.push({start,text});start+=text.length+1}
  let current=0
  lines.forEach((line,index)=>{if(line.start<=caret)current=index})
  if(!isTableLineAt(lines,current))return null
  let top=current;while(top>0&&isTableLineAt(lines,top-1))top--
  let bottom=current;while(bottom<lines.length-1&&isTableLineAt(lines,bottom+1))bottom++
  if(bottom<top+2||!isTableDelimiter(lines[top+1].text))return null
  const headSegments=tableSegments(lines[top].text,lines[top].start),currentSegments=tableSegments(lines[current].text,lines[current].start)
  const preamble=current===top&&caret<headSegments[0].from-1
  if(preamble&&direction<0)return null
  let column=0
  if(!preamble)currentSegments.forEach((segment,index)=>{if(segment.from-1<caret)column=index})
  column=Math.min(column,headSegments.length-1)
  const own=currentSegments[column],offsetInCell=preamble||!own?0:Math.min(Math.max(0,caret-own.from),own.to-own.from)
  let target=preamble?top+2:current+direction
  if(target===top+1)target+=direction
  if(target<top||target>bottom)return null
  const targetSegments=tableSegments(lines[target].text,lines[target].start),segment=targetSegments[Math.min(column,targetSegments.length-1)]
  return segment.from+Math.min(offsetInCell,segment.to-segment.from)
}
