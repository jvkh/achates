// Display-List für den Canvas-Zeichner von Editor und Lesemodus.
//
// Der Zeichner ruft wie gewohnt ctx.fillRect, ctx.fillText, ctx.beginPath usw. auf. Statt
// sofort auf den Canvas zu malen, merkt sich CanvasDisplayList jeden Aufruf in einer Ebene
// (layer). Gemessen wird weiter direkt am echten Kontext (measureText braucht den Font),
// gemalt wird erst in play(): Ebene für Ebene in fester Reihenfolge. Dadurch überdeckt kein
// späterer Hintergrund bereits gezeichneten Text, und ein Block kann einmal als Ganzes gemalt
// werden, nachdem seine Ausdehnung bekannt ist.
//
// Zustand (Farben, Font, Transformation, Linienstil, Schatten) ist unveränderlich: jede Änderung
// erzeugt ein neues Objekt. Jede Zeichenoperation hält deshalb nur eine Referenz darauf und
// bleibt beim Abspielen exakt so, wie sie aufgezeichnet wurde.

export const DISPLAY_LAYERS=5 as const
/** Reihenfolge beim Abspielen: 0 Callout-Flächen (samt Seitenfläche), 1 Flächen der Blöcke, 2 Zeilenbänder, 3 Inhalt, 4 Überlagerungen. */
export type DisplayLayer=0|1|2|3|4

type Matrix=[number,number,number,number,number,number]
type DrawState={
  fillStyle:string|CanvasGradient|CanvasPattern
  strokeStyle:string|CanvasGradient|CanvasPattern
  lineWidth:number
  lineCap:CanvasLineCap
  lineJoin:CanvasLineJoin
  lineDash:readonly number[]
  font:string
  textAlign:CanvasTextAlign
  textBaseline:CanvasTextBaseline
  globalAlpha:number
  shadowColor:string
  shadowBlur:number
  shadowOffsetX:number
  shadowOffsetY:number
  transform:Readonly<Matrix>
}
type PathSegment={method:string;args:unknown[];transform:Readonly<Matrix>}
type DisplayOp=
  |{kind:'call';method:'fillRect'|'strokeRect'|'clearRect'|'fillText'|'drawImage';args:unknown[];style:DrawState}
  |{kind:'path';method:'fill'|'stroke'|'clip';rule?:CanvasFillRule;path:PathSegment[];style:DrawState}
  |{kind:'save'}|{kind:'restore'}

const PATH_METHODS=new Set(['moveTo','lineTo','closePath','rect','roundRect','arc','arcTo','quadraticCurveTo','bezierCurveTo','ellipse'])

function multiply(a:Readonly<Matrix>,b:Matrix):Matrix{
  return [
    a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],
    a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],
    a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5],
  ]
}

export class CanvasDisplayList{
  readonly layers:DisplayOp[][]=Array.from({length:DISPLAY_LAYERS},()=>[])
  /** Ebene, in die der nächste Zeichenaufruf geschrieben wird. */
  layer:DisplayLayer=3
  /** Ist gesetzt, werden Zeichenaufrufe nur gemessen (außerhalb des Sichtbereichs). Zustand und Stapel laufen weiter. */
  muted=false
  private state:DrawState
  private stack:DrawState[]=[]
  private path:PathSegment[]=[]
  private lastApplied:DrawState|null=null

  constructor(private readonly target:CanvasRenderingContext2D){
    this.state={
      fillStyle:target.fillStyle,strokeStyle:target.strokeStyle,lineWidth:target.lineWidth,
      lineCap:target.lineCap,lineJoin:target.lineJoin,lineDash:[],font:target.font,
      textAlign:target.textAlign,textBaseline:target.textBaseline,globalAlpha:target.globalAlpha,
      shadowColor:target.shadowColor,shadowBlur:target.shadowBlur,shadowOffsetX:target.shadowOffsetX,
      shadowOffsetY:target.shadowOffsetY,transform:[1,0,0,1,0,0],
    }
  }

  // ---- Zustand: wirkt sofort (für Messungen) und wird mit der nächsten Zeichenoperation gespeichert.
  get fillStyle(){return this.state.fillStyle}
  set fillStyle(value){this.state={...this.state,fillStyle:value}}
  get strokeStyle(){return this.state.strokeStyle}
  set strokeStyle(value){this.state={...this.state,strokeStyle:value}}
  get lineWidth(){return this.state.lineWidth}
  set lineWidth(value){this.state={...this.state,lineWidth:value}}
  get lineCap(){return this.state.lineCap}
  set lineCap(value){this.state={...this.state,lineCap:value}}
  get lineJoin(){return this.state.lineJoin}
  set lineJoin(value){this.state={...this.state,lineJoin:value}}
  get font(){return this.state.font}
  set font(value){this.state={...this.state,font:value};this.target.font=value}
  get textAlign(){return this.state.textAlign}
  set textAlign(value){this.state={...this.state,textAlign:value}}
  get textBaseline(){return this.state.textBaseline}
  set textBaseline(value){this.state={...this.state,textBaseline:value}}
  get globalAlpha(){return this.state.globalAlpha}
  set globalAlpha(value){this.state={...this.state,globalAlpha:value}}
  get shadowColor(){return this.state.shadowColor}
  set shadowColor(value){this.state={...this.state,shadowColor:value}}
  get shadowBlur(){return this.state.shadowBlur}
  set shadowBlur(value){this.state={...this.state,shadowBlur:value}}
  get shadowOffsetX(){return this.state.shadowOffsetX}
  set shadowOffsetX(value){this.state={...this.state,shadowOffsetX:value}}
  get shadowOffsetY(){return this.state.shadowOffsetY}
  set shadowOffsetY(value){this.state={...this.state,shadowOffsetY:value}}

  setLineDash(segments:number[]){this.state={...this.state,lineDash:[...segments]}}

  // ---- Transformation: wird pro Operation mitgespeichert, daher kein Abspielen mit fremdem Zustand.
  setTransform(a:number,b:number,c:number,d:number,e:number,f:number){this.state={...this.state,transform:[a,b,c,d,e,f]}}
  translate(x:number,y:number){this.state={...this.state,transform:multiply(this.state.transform,[1,0,0,1,x,y])}}

  // ---- Stapel: Zustand und Ausschnitt (clip) werden beim Abspielen in derselben Reihenfolge gesetzt.
  save(){this.stack.push(this.state);this.broadcast({kind:'save'})}
  restore(){this.state=this.stack.pop()??this.state;this.broadcast({kind:'restore'})}
  /** Anzahl Operationen einer Ebene. Mit moveSince lassen sich Operationen, die danach angehängt wurden, an eine frühere Stelle derselben Ebene setzen. */
  mark(layer:DisplayLayer){return this.layers[layer].length}
  moveSince(layer:DisplayLayer,mark:number,to:number){const tail=this.layers[layer].splice(mark);this.layers[layer].splice(to,0,...tail)}
  /** Führt eine Zeichnung in der angegebenen Ebene aus; die Ebene vorher wird danach wiederhergestellt. */
  inLayer<T>(layer:DisplayLayer,draw:()=>T):T{const previous=this.layer;this.layer=layer;try{return draw()}finally{this.layer=previous}}

  // ---- Messen: immer am echten Kontext, mit dem Font, den der Zeichner gerade gesetzt hat.
  measureText(text:string){return this.target.measureText(text)}

  // ---- Rechtecke, Text, Bilder: eine Operation je Aufruf.
  fillRect(x:number,y:number,w:number,h:number){this.draw('fillRect',[x,y,w,h])}
  strokeRect(x:number,y:number,w:number,h:number){this.draw('strokeRect',[x,y,w,h])}
  clearRect(x:number,y:number,w:number,h:number){this.draw('clearRect',[x,y,w,h])}
  fillText(text:string,x:number,y:number,maxWidth?:number){this.draw('fillText',maxWidth===undefined?[text,x,y]:[text,x,y,maxWidth])}
  drawImage(image:CanvasImageSource,...rest:number[]){this.draw('drawImage',[image,...rest])}

  // ---- Pfade: Segmente samt Transformation; fill/stroke/clip bilden daraus eine Operation.
  beginPath(){this.path=[]}
  moveTo(x:number,y:number){this.segment('moveTo',[x,y])}
  lineTo(x:number,y:number){this.segment('lineTo',[x,y])}
  closePath(){this.segment('closePath',[])}
  rect(x:number,y:number,w:number,h:number){this.segment('rect',[x,y,w,h])}
  roundRect(...args:unknown[]){this.segment('roundRect',args)}
  arc(...args:number[]){this.segment('arc',args)}
  arcTo(...args:number[]){this.segment('arcTo',args)}
  quadraticCurveTo(...args:number[]){this.segment('quadraticCurveTo',args)}
  fill(rule?:CanvasFillRule){this.pathOp('fill',rule)}
  stroke(){this.pathOp('stroke')}
  clip(rule?:CanvasFillRule){this.pathOp('clip',rule)}

  /** Spielt alle Ebenen in fester Reihenfolge auf den echten Kontext ab. */
  play(target:CanvasRenderingContext2D){
    let last:DrawState|null=null
    const apply=(style:DrawState)=>{
      if(style===last)return
      last=style
      target.setTransform(...style.transform)
      target.fillStyle=style.fillStyle;target.strokeStyle=style.strokeStyle
      target.lineWidth=style.lineWidth;target.lineCap=style.lineCap;target.lineJoin=style.lineJoin
      target.setLineDash([...style.lineDash])
      target.font=style.font;target.textAlign=style.textAlign;target.textBaseline=style.textBaseline
      target.globalAlpha=style.globalAlpha
      target.shadowColor=style.shadowColor;target.shadowBlur=style.shadowBlur
      target.shadowOffsetX=style.shadowOffsetX;target.shadowOffsetY=style.shadowOffsetY
    }
    for(const layer of this.layers)for(const op of layer){
      if(op.kind==='save'){target.save();last=null;continue}
      if(op.kind==='restore'){target.restore();last=null;continue}
      if(op.kind==='call'){
        apply(op.style)
        ;(target[op.method] as (...args:unknown[])=>void)(...op.args)
        continue
      }
      // Pfadsegmente tragen ihre Transformation: Canvas rechnet Punkte beim Hinzufügen um.
      last=null
      target.beginPath()
      for(const segment of op.path){
        target.setTransform(...segment.transform)
        ;(target[segment.method as 'moveTo'] as (...args:unknown[])=>void)(...segment.args)
      }
      apply(op.style)
      if(op.method==='fill')target.fill(op.rule)
      else if(op.method==='stroke')target.stroke()
      else target.clip(op.rule)
      last=null
    }
  }

  private push(op:DisplayOp){this.layers[this.layer].push(op)}
  /** Ausschnitte und Stapel gelten in jeder Ebene: jede Ebene bekommt sie in derselben Reihenfolge, damit Zeichnungen in anderen Ebenen gleich beschnitten werden. */
  private broadcast(op:DisplayOp){for(const layer of this.layers)layer.push(op)}
  private draw(method:'fillRect'|'strokeRect'|'clearRect'|'fillText'|'drawImage',args:unknown[]){
    if(this.muted)return
    this.push({kind:'call',method,args,style:this.state})
  }
  private segment(method:string,args:unknown[]){
    if(!PATH_METHODS.has(method))throw new Error(`Pfadbefehl nicht unterstützt: ${method}`)
    this.path.push({method,args,transform:this.state.transform})
  }
  private pathOp(method:'fill'|'stroke'|'clip',rule?:CanvasFillRule){
    const op:DisplayOp={kind:'path',method,rule,path:[...this.path],style:this.state}
    if(method==='clip'){this.broadcast(op);return}
    if(!this.muted)this.push(op)
  }
}

// Ebenen-Konstanten, damit Aufrufer nicht mit Zahlen hantieren.
// Callout-Flächen liegen unter allen Blöcken: innere Callouts werden nach den äußeren gemalt und dürfen deren Flächen nicht übermalen, Codeblöcke und Tabellen darin bleiben darüber.
export const LAYER_CALLOUTS:DisplayLayer=0
export const LAYER_BLOCKS:DisplayLayer=1
export const LAYER_BANDS:DisplayLayer=2
export const LAYER_CONTENT:DisplayLayer=3
export const LAYER_OVERLAY:DisplayLayer=4
