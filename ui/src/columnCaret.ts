// Cursorbewegung mit Pfeiltasten innerhalb von Spalten ([!col] / [!colbreak]).
//
// Die Spalten liegen im Quelltext hintereinander, werden aber nebeneinander gezeichnet. Die
// Stationen (sichtbare Caret-Positionen) kommen aus dem Layout; jede trägt die Spaltenkennung
// (linke Kante der Spaltenbox, null außerhalb von Spalten) und markiert, ob sie zu einer
// Spaltenmarkierungszeile gehört. Diese Zeilen sind keine Cursorstationen innerhalb einer Spalte.
//
// Regeln:
//  - Links am Anfang einer Spalte: Ende der vorherigen Spalte; in der ersten Spalte: Ende des
//    Textes vor dem Spaltenblock.
//  - Rechts am Ende einer Spalte: Anfang der folgenden Spalte; in der letzten Spalte: die
//    Station nach dem Spaltenblock.
//  - Hoch in der ersten Zeile einer Spalte: die Position mit gleicher x-Lage (Zielspalte)
//    in der letzten Zeile der vorherigen Spalte.
//  - Runter in der letzten Zeile einer Spalte: die erste Position der nächsten Spalte.
//  - Runter von außerhalb, wenn die nächste Zeile zu einem Spaltenblock gehört: in die erste Spalte,
//    erste Zeile, bei gleicher x-Lage. Liegt die x-Ausgangsposition rechts von der rechten Kante der
//    ersten Spalte, ans Ende dieser Zeile. Hoch von außerhalb: entsprechend in die letzte Spalte,
//    untere Zeile, bzw. ans Zeilenende der unteren Zeile.
// Liefert null, wenn die Taste hier nicht zuständig ist; dann greift das bisherige Verhalten.

export type CaretStop={offset:number;x:number;y:number;column:number|null;columnRight?:number|null;marker?:boolean;lineStart?:boolean;lineEnd?:boolean}
export type ColumnKey='ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown'
export type ColumnCaretMove={offset:number;x:number}

const ROW_TOLERANCE=.5
// Eine Bildzeile (Markdown-Bild) rückt die Schreibposition nicht weiter: Zeilenanfang und -ende liegen
// nur wenige Pixel auseinander.
const SAME_SPOT_TOLERANCE=6

const isColumnStop=(stop:CaretStop)=>stop.column!==null||stop.marker===true

/**
 * Ziel einer Pfeiltaste, wenn der Caret in einer Spalte steht und die Taste einen Spaltenrand
 * überschreitet (oder hoch/runter zwischen Spalten wechselt), sowie hoch/runter von außerhalb
 * in einen angrenzenden Spaltenblock. `goalX` ist die gemerkte x-Position für vertikale Bewegung.
 */
export function columnCaretMove(stops:readonly CaretStop[],at:number,key:ColumnKey,goalX:number|null):ColumnCaretMove|null{
  const byOffset=new Map<number,CaretStop>()
  for(const stop of stops)if(!byOffset.has(stop.offset))byOffset.set(stop.offset,stop)
  const sorted=[...byOffset.values()].sort((a,b)=>a.offset-b.offset)
  const index=sorted.findIndex(stop=>stop.offset===at)
  if(index<0)return null
  const current=sorted[index]
  if(current.marker)return null
  if(current.column===null){
    if(key==='ArrowUp'||key==='ArrowDown')return outsideVerticalMove(sorted,current,key==='ArrowUp',goalX)
    return null
  }

  // Zusammenhängender Spaltenblock im Quelltext; Stationen außerhalb grenzen ihn ab.
  let start=index
  while(start>0&&isColumnStop(sorted[start-1]))start--
  let end=index
  while(end<sorted.length-1&&isColumnStop(sorted[end+1]))end++
  const run=sorted.slice(start,end+1).filter(stop=>!stop.marker)

  if(key==='ArrowLeft'||key==='ArrowRight'){
    const i=run.findIndex(stop=>stop.offset===at)
    const next=run[i+(key==='ArrowLeft'?-1:1)]
    if(next)return {offset:next.offset,x:next.x}
    // Quelltextfolge über den Block hinaus: vor dem Block bzw. nach dem Block.
    const outside=key==='ArrowLeft'?sorted[start-1]:sorted[end+1]
    return outside?{offset:outside.offset,x:outside.x}:null
  }

  const columns=[...new Set(run.map(stop=>stop.column as number))].sort((a,b)=>a-b)
  const ci=columns.indexOf(current.column)
  const up=key==='ArrowUp'
  const mine=run.filter(stop=>stop.column===current.column)
  const atEdge=up?!mine.some(stop=>stop.y<current.y-ROW_TOLERANCE):!mine.some(stop=>stop.y>current.y+ROW_TOLERANCE)
  if(!atEdge)return null
  const neighbor=columns[ci+(up?-1:1)]
  if(neighbor===undefined)return null
  const others=run.filter(stop=>stop.column===neighbor)
  if(up)return upTarget(others,goalX??current.x)
  const first=others.reduce((a,b)=>b.offset<a.offset?b:a)
  return {offset:first.offset,x:first.x}
}

/**
 * Hoch/runter von einer Station außerhalb der Spalten: nur wenn die nächste sichtbare Zeile
 * (ohne Markierungszeilen) Spaltenstationen enthält. Runter geht in die erste Spalte, hoch in
 * die letzte Spalte dieser Zeile.
 */
function outsideVerticalMove(sorted:readonly CaretStop[],current:CaretStop,up:boolean,goalX:number|null):ColumnCaretMove|null{
  const text=sorted.filter(stop=>!stop.marker)
  const candidates=text.filter(stop=>up?stop.y<current.y-ROW_TOLERANCE:stop.y>current.y+ROW_TOLERANCE)
  if(!candidates.length)return null
  const rowY=up?Math.max(...candidates.map(stop=>stop.y)):Math.min(...candidates.map(stop=>stop.y))
  const row=candidates.filter(stop=>Math.abs(stop.y-rowY)<=ROW_TOLERANCE)
  const rowColumns=row.filter(stop=>stop.column!==null)
  if(!rowColumns.length)return null
  const column=up?Math.max(...rowColumns.map(stop=>stop.column as number)):Math.min(...rowColumns.map(stop=>stop.column as number))
  const pool=text.filter(stop=>stop.column===column&&(up?stop.offset<current.offset:stop.offset>current.offset))
  if(!pool.length)return null
  // Zeile, in die gesprungen wird: unten bei "hoch", oben bei "runter".
  const targetY=up?rowY:pool.reduce((a,b)=>b.offset<a.offset?b:a).y
  const lineStops=pool.filter(stop=>Math.abs(stop.y-targetY)<=ROW_TOLERANCE)
  const goal=goalX??current.x
  const right=rowColumns.find(stop=>stop.column===column)?.columnRight
  if(right!=null&&goal>right){
    // Rechts neben der Spalte: ans Ende der Zeile.
    const end=lineStops.find(stop=>stop.lineEnd)??lineStops.reduce((a,b)=>b.offset>a.offset?b:a)
    return {offset:end.offset,x:end.x}
  }
  if(up)return upTarget(lineStops,goal)
  return nearestInRow(lineStops,goal)
}

/** Nächste Station an `goal`; bei gleichem Abstand die spätere. */
function nearestInRow(stops:readonly CaretStop[],goal:number):ColumnCaretMove|null{
  let best:CaretStop|null=null
  for(const stop of stops){
    if(!best)best=stop
    else {
      const d=Math.abs(stop.x-goal),bestD=Math.abs(best.x-goal)
      if(d<bestD-ROW_TOLERANCE||(Math.abs(d-bestD)<=ROW_TOLERANCE&&stop.offset>best.offset))best=stop
    }
  }
  return best?{offset:best.offset,x:best.x}:null
}

/** Position in der unteren Zeile eines Spaltenblocks mit der x-Lage am nächsten an `goal`. */
function upTarget(others:readonly CaretStop[],goal:number):ColumnCaretMove|null{
  if(!others.length)return null
  const bottom=Math.max(...others.map(stop=>stop.y))
  // Bei gleichem Abstand gewinnt die spätere Station: eine Bildzeile hat Anfang und Ende an
  // derselben x-Lage, und "hoch" soll dort ans Zeilenende.
  let best:CaretStop|null=null
  for(const stop of others){
    if(Math.abs(stop.y-bottom)>ROW_TOLERANCE)continue
    if(!best)best=stop
    else {
      const d=Math.abs(stop.x-goal),bestD=Math.abs(best.x-goal)
      if(d<bestD-ROW_TOLERANCE||(Math.abs(d-bestD)<=ROW_TOLERANCE&&stop.offset>best.offset))best=stop
    }
  }
  if(best?.lineStart){
    const chosen:CaretStop=best
    const end=others.find(stop=>stop.lineEnd&&Math.abs(stop.y-chosen.y)<=ROW_TOLERANCE&&Math.abs(stop.x-chosen.x)<=SAME_SPOT_TOLERANCE)
    if(end)best=end
  }
  return best?{offset:best.offset,x:best.x}:null
}
