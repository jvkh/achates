// Farbfelder wie im Textfarben-Popup: Schrift- und Hintergrundfarben mit Vorgaben und eigener Farbe.
import {t} from './i18n'
import {KEEP_COLOR} from './markdownMarkers'
export const colorTagForegrounds=['#d94b54','#a82d36','#e28b2f','#b8641a','#d8a72e','#39a86b','#22784c','#2aa198','#1b6f69','#35a4d6','#2368a2','#5b6ad0','#3d4a9c','#9b6dd1','#6e44a8','#d9548f','#a83068','#718096','#1f2937']
export const colorTagBackgrounds=['#fbd5d7','#f4a7ad','#fde3c2','#f9c88a','#fbf0bf','#cdeedc','#98d9b4','#c4ebe8','#8fd6cf','#c9e7f7','#93cdef','#d6dbf7','#aab5ec','#e4d6f6','#c8b0ec','#f9d3e4','#f1a6c9','#e2e8f0','#374151']
export function ColorTagRow({label,customLabel,value,presets,onChange,disabled=false}:{label:string;customLabel:string;value:string;presets:string[];onChange:(color:string)=>void;disabled?:boolean}){
  const swatch=(color:string,name:string)=><button key={name} type="button" className={`color-tag-swatch${value===color?' selected':''}`} data-hint={name} aria-label={name} aria-pressed={value===color} style={{backgroundColor:color}} onClick={()=>onChange(color)}/>
  return <div className={`color-tag-row${disabled?' is-disabled':''}`} role="group" aria-label={label}><span className="color-tag-label">{label}</span><div className="color-tag-swatches"><button type="button" className={`color-tag-swatch none${value===''?' selected':''}`} data-hint={t('{label}: keine',{label})} aria-label={t('{label}: keine',{label})} aria-pressed={value===''} onClick={()=>onChange('')}/>{presets.map(color=>swatch(color,`${label} ${color}`))}<label className="color-tag-custom" data-hint={customLabel}><input type="color" value={value&&value!==KEEP_COLOR?value:'#808080'} aria-label={customLabel} onChange={event=>onChange(event.currentTarget.value)}/></label></div></div>
}
