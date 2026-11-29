// Symbole aus der Symbolbibliothek für Callout-Köpfe ("[!info:name]"). Das SVG wird einmal aus dem Lucide-Symbol gerendert und dann eingefärbt,
// für den Canvas als Bild (wie Medien, mit onLoad zum Neuzeichnen) und für den HTML-Export als Markup.
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import dynamicIconImports from 'lucide-react/dynamicIconImports'

type IconLoader=()=>Promise<{default:unknown}>
const loaders=dynamicIconImports as unknown as Record<string,IconLoader>
const svgByName=new Map<string,string>()
const loading=new Map<string,Promise<string|null>>()
const images=new Map<string,HTMLImageElement>()

// Name aus der Bibliothek; "_" zählt wie "-" (alarm_clock = alarm-clock). null, wenn es kein Symbol gibt.
export function calloutIconKey(name:string){if(!name)return null;const has=(key:string)=>Object.prototype.hasOwnProperty.call(loaders,key);if(has(name))return name;const dashed=name.replace(/_/g,'-');return has(dashed)?dashed:null}
export function isCalloutIconName(name:string){return calloutIconKey(name)!==null}

// Lädt das Symbol (einmalig) und liefert sein SVG mit "currentColor"; null bei unbekanntem Namen.
export function loadCalloutIconSvg(input:string):Promise<string|null>{
  const name=calloutIconKey(input)
  if(name===null)return Promise.resolve(null)
  const known=svgByName.get(name)
  if(known!==undefined)return Promise.resolve(known)
  let pending=loading.get(name)
  if(!pending){
    pending=loaders[name]()
      .then(module=>{const svg=renderToStaticMarkup(createElement(module.default as never,{size:24,strokeWidth:2}));svgByName.set(name,svg);return svg})
      .catch(()=>null)
      .finally(()=>loading.delete(name))
    loading.set(name,pending)
  }
  return pending
}

// SVG in einer Farbe; null, solange das Symbol noch nicht geladen ist.
export function calloutIconMarkup(input:string,color:string){
  const svg=svgByName.get(calloutIconKey(input)??'')
  return svg===undefined?null:svg.replace(/currentColor/g,color)
}

// Bild für den Canvas. Ist es noch nicht geladen, ruft onLoad nach dem Laden zum Neuzeichnen auf.
export function calloutIconImage(input:string,color:string,onLoad:()=>void):HTMLImageElement|null{
  const name=calloutIconKey(input)
  if(name===null)return null
  const markup=calloutIconMarkup(name,color)
  if(markup===null){
    void loadCalloutIconSvg(name).then(svg=>{if(svg!==null)onLoad()})
    return null
  }
  const key=`${name}|${color}`
  let image=images.get(key)
  if(!image){
    image=new Image()
    images.set(key,image)
    image.onload=onLoad
    image.src=`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  }
  return image.complete&&image.naturalWidth?image:null
}

// Alle Symbole eines Textes vorladen, bevor synchron exportiert wird.
export async function preloadCalloutIcons(markdown:string){
  const names=new Set<string>()
  for(const match of markdown.matchAll(/\[![A-Za-z0-9_-]+:([^\]:\s]+)(?::shadow)?\]/gi))names.add(match[1])
  await Promise.all([...names].map(name=>loadCalloutIconSvg(name)))
}
