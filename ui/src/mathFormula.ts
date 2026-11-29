// Formeln mit KaTeX: HTML für den Export, Maße und Rasterbild für die Canvas-Ansicht.
// Die Canvas misst die Formel im DOM und zeichnet ein SVG-Bild mit denselben Schriften, damit sie in jeder Farbe des Themas erscheint.
import katex from 'katex'
import katexCssText from 'katex/dist/katex.min.css?inline'

// Rand um die Formel, damit Klammern und Überhänge im Bild nicht abgeschnitten werden.
const PAD=2

type FormulaBox={width:number;height:number;baseline:number}
type FormulaPicture={box:FormulaBox;image:HTMLImageElement|null}

// Die Stylesheet-Regeln von KaTeX sind global geladen, damit Messung und Export dieselben Klassen nutzen.
const style=document.createElement('style')
style.textContent=katexCssText
document.head.append(style)

export function formulaHtml(tex:string,display:boolean){
  return katex.renderToString(tex,{displayMode:display,throwOnError:false,output:'html',trust:false})
}

// Grundlinie als unsichtbarer Anker, damit die Messung die Schriftlinie kennt.
const wrapperHtml=(tex:string,display:boolean)=>`<span data-baseline="" style="display:inline-block;width:0;height:0"></span>${formulaHtml(tex,display)}`

// Die KaTeX-Schriften werden als Data-URI eingebettet, weil ein SVG-Bild keine Seitenschriften sieht.
let stylesheet:Promise<string>|null=null
export function katexStylesheet(){
  return stylesheet??=embedFontFiles(katexCssText)
}
async function embedFontFiles(css:string){
  // Nur das woff2-Format wird benötigt; die Ausweichformate entfallen.
  const trimmed=css.replace(/,url\([^)]*\) format\("(?:woff|truetype)"\)/g,'')
  const urls=[...new Set([...trimmed.matchAll(/url\(([^)]+)\)/g)].map(match=>match[1].replace(/["']/g,'')))]
  const data=new Map<string,string>()
  await Promise.all(urls.map(async url=>{
    try{
      const response=await fetch(new URL(url,location.href))
      if(!response.ok)return
      data.set(url,`data:font/woff2;base64,${toBase64(new Uint8Array(await response.arrayBuffer()))}`)
    }catch{
      // Ohne Datei bleibt die Regel stehen; der Browser lädt die Schrift dann über die URL.
    }
  }))
  return trimmed.replace(/url\(([^)]+)\)/g,(_match,url:string)=>`url(${data.get(url.replace(/["']/g,''))??url})`)
}
function toBase64(bytes:Uint8Array){
  let binary=''
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
  return btoa(binary)
}

// Maße einer Formel, gemessen im DOM mit der Schriftgröße des Textes.
const metrics=new Map<string,FormulaBox>()
let probe:HTMLDivElement|null=null
function measure(tex:string,display:boolean,fontSize:number):FormulaBox{
  const key=`${display?'d':'i'}|${fontSize}|${tex}`
  const known=metrics.get(key)
  if(known)return known
  if(!probe){
    probe=document.createElement('div')
    probe.style.cssText='position:absolute;left:-100000px;top:0;visibility:hidden;white-space:nowrap;line-height:normal'
    document.body.append(probe)
  }
  probe.style.fontSize=`${fontSize}px`
  probe.innerHTML=wrapperHtml(tex,display)
  const box=probe.getBoundingClientRect()
  const baseline=probe.querySelector('[data-baseline]')!.getBoundingClientRect()
  const result={width:box.width,height:box.height,baseline:baseline.bottom-box.top}
  metrics.set(key,result)
  return result
}

// Rasterbilder je Formel, Schriftgröße und Farbe; sie werden asynchron erzeugt und melden sich danach über die Listener.
type Raster={image:HTMLImageElement|null;failed:boolean;listeners:Set<()=>void>}
const rasters=new Map<string,Raster>()

// Liefert Maße sofort und das Bild, sobald es fertig ist; onReady wird dann aufgerufen, damit die Canvas neu zeichnet.
export function formulaPicture(tex:string,display:boolean,fontSize:number,color:string,onReady:()=>void=()=>{}):FormulaPicture{
  const measured=measure(tex,display,fontSize)
  const box:FormulaBox={width:measured.width+PAD*2,height:measured.height+PAD*2,baseline:measured.baseline+PAD}
  const key=`${display?'d':'i'}|${fontSize}|${color}|${tex}`
  let raster=rasters.get(key)
  if(!raster){
    raster={image:null,failed:false,listeners:new Set()}
    rasters.set(key,raster)
    void rasterize(raster,tex,display,fontSize,color,measured)
  }
  raster.listeners.add(onReady)
  return {box,image:raster.image}
}

async function rasterize(raster:Raster,tex:string,display:boolean,fontSize:number,color:string,measured:FormulaBox){
  try{
    const css=await katexStylesheet()
    await document.fonts.ready
    const width=measured.width+PAD*2,height=measured.height+PAD*2,safeColor=color.replace(/[<>"&]/g,'')
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><style>${css}</style><foreignObject width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:absolute;left:${PAD}px;top:${PAD}px;font-size:${fontSize}px;line-height:normal;white-space:nowrap;color:${safeColor}">${wrapperHtml(tex,display)}</div></foreignObject></svg>`
    const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}))
    try{
      const image=new Image()
      image.src=url
      await image.decode()
      raster.image=image
    }finally{
      URL.revokeObjectURL(url)
    }
  }catch{
    raster.failed=true
  }
  for(const listener of raster.listeners)listener()
}

// Schriften werden nach dem Laden neu gemessen; alte Maße und Bilder können sonst falsch sein.
document.fonts.addEventListener('loadingdone',()=>{
  metrics.clear()
  for(const raster of rasters.values()){
    raster.image=null
    for(const listener of raster.listeners)listener()
  }
  rasters.clear()
})
