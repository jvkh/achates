import {describe, expect, it} from 'vitest'
import {CanvasDisplayList, LAYER_BANDS, LAYER_BLOCKS, LAYER_CONTENT, LAYER_OVERLAY} from './canvasDisplayList'

// Protokollierender Fake-Kontext: jede Zeichen- und Pfadmethode wird mit ihren Argumenten festgehalten.
function fakeTarget(){
  const log:string[]=[]
  const target:Record<string,unknown>={
    fillStyle:'#000',strokeStyle:'#000',lineWidth:1,lineCap:'butt',lineJoin:'miter',font:'10px sans-serif',
    textAlign:'start',textBaseline:'alphabetic',globalAlpha:1,shadowColor:'',shadowBlur:0,shadowOffsetX:0,shadowOffsetY:0,
    measureText:(text:string)=>({width:text.length*2}),
  }
  for(const name of ['save','restore','beginPath','closePath','fill','stroke','fillRect','fillText','moveTo','lineTo','rect','clip','setLineDash','setTransform'])
    target[name]=(...args:unknown[])=>{log.push(`${name}(${args.map(a=>JSON.stringify(a)).join(',')})`)}
  // Eigenschaften werden beim Zuweisen mitgeschrieben, damit die Reihenfolge der Zustandsänderungen sichtbar ist.
  const proxy=new Proxy(target,{set(object,key,value){log.push(`${String(key)}=${JSON.stringify(value)}`);object[key as string]=value;return true}})
  return {target:proxy as unknown as CanvasRenderingContext2D,log}
}

describe('CanvasDisplayList', () => {
  it('spielt die Ebenen in fester Reihenfolge ab, unabhängig von der Aufrufreihenfolge', () => {
    const {target,log}=fakeTarget()
    const rec=new CanvasDisplayList(target)
    rec.layer=LAYER_CONTENT;rec.fillText('text',1,2)
    rec.layer=LAYER_BLOCKS;rec.fillRect(0,0,5,5)
    rec.layer=LAYER_BANDS;rec.fillRect(9,9,1,1)
    rec.layer=LAYER_OVERLAY;rec.fillRect(7,7,1,1)
    rec.play(target)
    const draws=log.filter(line=>/^(fillRect|fillText)/.test(line))
    expect(draws).toEqual(['fillRect(0,0,5,5)','fillRect(9,9,1,1)','fillText("text",1,2)','fillRect(7,7,1,1)'])
  })

  it('merkt sich den Zustand pro Zeichenaufruf, auch wenn er später geändert wird', () => {
    const {target,log}=fakeTarget()
    const rec=new CanvasDisplayList(target)
    rec.fillStyle='#f00';rec.fillRect(0,0,1,1)
    rec.fillStyle='#0f0';rec.fillRect(2,2,1,1)
    rec.play(target)
    const fills=log.filter(line=>line.startsWith('fillRect')||line.startsWith('fillStyle'))
    expect(fills.indexOf('fillStyle="#f00"')).toBeLessThan(fills.indexOf('fillRect(0,0,1,1)'))
    expect(fills.indexOf('fillStyle="#0f0"')).toBeGreaterThan(fills.indexOf('fillRect(0,0,1,1)'))
  })

  it('misst mit dem echten Font, bevor gezeichnet wird', () => {
    const {target}=fakeTarget()
    const rec=new CanvasDisplayList(target)
    rec.font='20px serif'
    expect(rec.measureText('abc').width).toBe(6)
    expect(target.font).toBe('20px serif')
  })

  it('beginnt jeden Pfad am Zielkontext neu und füllt ihn mit der Transformation des Segments', () => {
    const {target,log}=fakeTarget()
    const rec=new CanvasDisplayList(target)
    rec.beginPath();rec.rect(1,1,2,2);rec.fill()
    rec.play(target)
    const begin=log.indexOf('beginPath()')
    expect(begin).toBeGreaterThanOrEqual(0)
    expect(log[begin+1]).toBe('setTransform(1,0,0,1,0,0)')
    expect(log.slice(begin).some(line=>line==='rect(1,1,2,2)')).toBe(true)
  })

  it('schreibt Ausschnitte und save/restore in jede Ebene, damit alle Ebenen gleich beschnitten werden', () => {
    const {target,log}=fakeTarget()
    const rec=new CanvasDisplayList(target)
    rec.save();rec.beginPath();rec.rect(0,0,3,3);rec.clip();rec.layer=LAYER_BLOCKS;rec.fillRect(0,0,9,9);rec.restore()
    rec.play(target)
    // Ein Ausschnitt in Ebene 2 gilt auch für die Fläche in Ebene 0: erst clip, dann fillRect, dann restore.
    const clipAt=log.indexOf('clip()')
    const fillAt=log.indexOf('fillRect(0,0,9,9)')
    expect(clipAt).toBeGreaterThanOrEqual(0)
    expect(clipAt).toBeLessThan(fillAt)
    expect(log.filter(line=>line==='save()').length).toBe(log.filter(line=>line==='restore()').length)
  })

  it('verschiebt angehängte Operationen an eine frühere Stelle derselben Ebene', () => {
    const {target,log}=fakeTarget()
    const rec=new CanvasDisplayList(target)
    rec.layer=LAYER_BLOCKS;rec.fillRect(1,1,1,1)
    const slot=rec.mark(LAYER_BLOCKS)
    rec.fillRect(2,2,1,1)
    rec.fillRect(3,3,1,1)
    rec.moveSince(LAYER_BLOCKS,slot,0)
    rec.play(target)
    const draws=log.filter(line=>line.startsWith('fillRect'))
    expect(draws).toEqual(['fillRect(2,2,1,1)','fillRect(3,3,1,1)','fillRect(1,1,1,1)'])
  })

  it('übernimmt Transformationen aus translate beim Abspielen der Zeichnung', () => {
    const {target,log}=fakeTarget()
    const rec=new CanvasDisplayList(target)
    rec.save();rec.translate(10,0);rec.fillRect(0,0,1,1);rec.restore()
    rec.fillRect(5,5,1,1)
    rec.play(target)
    expect(log).toContain('setTransform(1,0,0,1,10,0)')
  })
})
