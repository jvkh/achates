// Mermaid-Diagramme: die Canvas zeichnet das gerenderte SVG als Rasterbild wie Formeln; der HTML-Export bettet das Mermaid-Skript ein.
// Mermaid wird erst beim ersten Diagramm geladen, damit die Hauptdatei klein bleibt.

type MermaidApi=typeof import('mermaid').default
type Size={width:number;height:number}

// Platzhalter-Höhe, solange das Diagramm noch gerendert wird; verhindert Sprünge im Textfluss.
const PENDING_HEIGHT=120

// Fenstersprache "mermaid" bzw. "mermaid" mit weiteren Angaben in derselben Zeile.
export function isMermaidLanguage(language:string){
  return language.trim().split(/\s+/,1)[0]?.toLowerCase()==='mermaid'
}

let api:Promise<MermaidApi>|null=null
function loadApi(){
  return api??=import('mermaid').then(module=>module.default)
}

// Mermaid nutzt pro Lauf gemeinsamen Zustand (Theme, temporäre Knoten); Renderings laufen daher nacheinander.
let queue:Promise<unknown>=Promise.resolve()
let counter=0
function renderSvg(source:string,dark:boolean){
  const run=queue.then(async()=>{
    const mermaid=await loadApi()
    // suppressErrorRendering: sonst zeichnet Mermaid bei Fehlern seine "Syntax error in text"-Grafik in die Seite.
    mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,theme:dark?'dark':'default'})
    const {svg}=await mermaid.render(`achates-mermaid-${++counter}`,source)
    return svg
  })
  queue=run.catch(()=>{})
  return run
}

// Natürliche Größe aus der viewBox; Mermaid setzt die Breite auf 100 %, deshalb nicht aus width/height lesen.
function svgSize(root:Element):Size{
  const viewBox=root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if(viewBox&&viewBox.length===4&&viewBox[2]>0&&viewBox[3]>0)return {width:viewBox[2],height:viewBox[3]}
  return {width:parseFloat(root.getAttribute('width')||'')||300,height:parseFloat(root.getAttribute('height')||'')||150}
}

type Raster={image:HTMLImageElement|null;size:Size|null;failed:boolean;listeners:Set<()=>void>}
const rasters=new Map<string,Raster>()

async function rasterize(raster:Raster,source:string,dark:boolean){
  try{
    const svg=await renderSvg(source,dark)
    const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement
    const size=svgSize(root)
    root.setAttribute('width',String(size.width))
    root.setAttribute('height',String(size.height))
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml;charset=utf-8'}))
    try{
      const image=new Image()
      image.src=url
      await image.decode()
      raster.image=image
      raster.size=size
    }finally{
      URL.revokeObjectURL(url)
    }
  }catch{
    raster.failed=true
  }
  for(const listener of raster.listeners)listener()
}

// Liefert die Zeichnung sofort: Platz für das Diagramm ist reserviert, das Bild folgt über onReady.
// failed=true heißt: Das Diagramm lässt sich nicht rendern; die Canvas zeigt dann den Quelltext.
export function mermaidPicture(source:string,dark:boolean,maxWidth:number,onReady?:()=>void):{box:Size;image:HTMLImageElement|null;failed:boolean}{
  const key=`${dark?'d':'l'}|${source}`
  let raster=rasters.get(key)
  if(!raster){
    raster={image:null,size:null,failed:false,listeners:new Set()}
    rasters.set(key,raster)
    void rasterize(raster,source,dark)
  }
  if(onReady)raster.listeners.add(onReady)
  if(raster.failed||!raster.size)return {box:{width:maxWidth,height:PENDING_HEIGHT},image:null,failed:raster.failed}
  // Zu breite Diagramme werden verkleinert, nie vergrößert.
  const scale=Math.min(1,maxWidth/raster.size.width)
  return {box:{width:raster.size.width*scale,height:raster.size.height*scale},image:raster.image,failed:false}
}

// Skript für den HTML-Export: Mermaid wird als Datei eingebettet, damit die Notiz ohne Netz läuft.
// Das Modul wird erst beim Export geladen (eigener Chunk).
export async function mermaidExportScript(){
  const {default: script}=await import('mermaid/dist/mermaid.min.js?raw')
  return `<script>${script}</script>\n<script>mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,theme:'default'});mermaid.run({querySelector:'.mermaid'})</script>`
}
