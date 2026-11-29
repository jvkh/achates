import {describe,expect,it} from 'vitest'
import {designCalloutLines, newCalloutLines, readCalloutDesign, titleTextFor, type CalloutDesign} from './calloutDesign'
import {parseCalloutHeader} from './markdownAnnotations'
import {readCalloutHead} from './markdownMarkers'

const base:CalloutDesign={type:'info',icon:'',shadow:false,marker:'',title:'',background:'',titleBackground:'',titleTextColor:'',textColor:''}

describe('Callout-Kopf mit Symbol und Schatten',()=>{
  it('liest Symbol, Schatten und Zustand',()=>{
    expect(readCalloutHead('[!info:img_link:shadow]+ Titel')).toMatchObject({type:'info',icon:'img_link',shadow:true,marker:'+'})
    expect(readCalloutHead('[!info::shadow]')).toMatchObject({type:'info',icon:'',shadow:true,marker:''})
    expect(readCalloutHead('[!info:file-text]- x')).toMatchObject({icon:'file-text',shadow:false,marker:'-'})
    expect(readCalloutHead('[!info] x')).toMatchObject({icon:'',shadow:false})
    expect(readCalloutHead('[!info:img_link:glow] x')).toBeNull()
    expect(readCalloutHead('[!info:★:shadow] x')).toMatchObject({type:'info',icon:'★',shadow:true})
    expect(readCalloutHead('[!info:✓]- x')).toMatchObject({icon:'✓',marker:'-'})
  })
  it('parseCalloutHeader kennt Symbol und Schatten und behält den Titel',()=>{
    const header=parseCalloutHeader('> [!info:img_link:shadow]+ [!C:#ffffff:#2b6cb0] Titel',true,true)
    expect(header).toMatchObject({type:'info',icon:'img_link',shadow:true,marker:'+',title:'Titel'})
    expect(header?.color).toMatchObject({foreground:'#ffffff',background:'#2b6cb0'})
  })
})

describe('Gestaltung schreiben',()=>{
  it('neuer Callout mit allen Angaben',()=>{
    const design:CalloutDesign={...base,icon:'img_link',shadow:true,marker:'+',title:'Titel',titleBackground:'#2b6cb0',background:'#eef4fb',textColor:'#35a4d6'}
    expect(newCalloutLines(design,'',[])).toEqual([
      '> [!info:img_link:shadow]+ [!C:#ffffff:#2b6cb0] Titel',
      '> [!C+:#35a4d6:#eef4fb]',
    ])
  })
  it('Auswahl bleibt Inhalt, Farbmarke steht in der ersten Zeile',()=>{
    const design:CalloutDesign={...base,background:'#eef4fb'}
    expect(newCalloutLines(design,'  ',['eins','zwei'])).toEqual([
      '  > [!info]',
      '  > [!C+:*:#eef4fb] eins',
      '  > zwei',
    ])
  })
  it('Ändern erhält den vorhandenen Körper und ersetzt nur Kopf und Farbmarke',()=>{
    const lines=['> [!note]- Alt [!C:#000000:#ffffff]','>[!C+:#111111:#222222] Erster Absatz','>','> zweiter Absatz']
    const design:CalloutDesign={...base,type:'info',icon:'img_link',marker:'+',title:'Neu',titleBackground:'#2b6cb0'}
    expect(designCalloutLines(lines,0,design)).toEqual([
      '> [!info:img_link]+ [!C:#ffffff:#2b6cb0] Neu',
      '> Erster Absatz',
      '>',
      '> zweiter Absatz',
    ])
  })
  it('fügt eine Farbmarke ohne vorhandenen Körper als eigene Zeile ein',()=>{
    const lines=['> [!tip] Titel','> Text']
    expect(designCalloutLines(lines,0,{...base,type:'tip',title:'Titel',textColor:'#35a4d6',background:'#ffffff'})).toEqual([
      '> [!tip] Titel',
      '> [!C+:#35a4d6:#ffffff] Text',
    ])
  })
  it('Typ-Wechsel ohne Gestaltung entfernt die alte Farbmarke, Inhalt bleibt',()=>{
    const lines=['> [!info]','> [!C+:#111111:#222222] Inhalt']
    expect(designCalloutLines(lines,0,{...base,type:'warning'})).toEqual(['> [!warning]','> Inhalt'])
  })
})

describe('Gestaltung lesen',()=>{
  it('liest Dialogwerte aus Kopf und Körper',()=>{
    const lines=['> [!info::shadow]- [!C:#ffffff:#2b6cb0] Titel','> [!C+:#35a4d6:*] Inhalt']
    expect(readCalloutDesign(lines,0)).toEqual({type:'info',icon:'',shadow:true,marker:'-',title:'Titel',background:'',titleBackground:'#2b6cb0',titleTextColor:'',textColor:'#35a4d6'})
  })
  it('Schreiben und Lesen ergeben dieselben Werte',()=>{
    const design:CalloutDesign={...base,type:'todo',icon:'file-text',shadow:true,marker:'+',title:'Aufgabe',titleBackground:'#2b6cb0',background:'#eef4fb',textColor:'#1a202c'}
    const lines=designCalloutLines(['> [!info] x','> Körper'],0,design)
    expect(readCalloutDesign(lines,0)).toEqual(design)
  })
  it('eigene Titelschrift bleibt erhalten, auch ohne Titelfläche',()=>{
    const custom:CalloutDesign={...base,type:'info',title:'Titel',titleBackground:'#2b6cb0',titleTextColor:'#ffff00'}
    const lines=designCalloutLines(['> [!info] x'],0,custom)
    expect(lines[0]).toBe('> [!info] [!C:#ffff00:#2b6cb0] Titel')
    expect(readCalloutDesign(lines,0)).toEqual(custom)
    const textOnly:CalloutDesign={...base,type:'info',title:'Titel',titleTextColor:'#ffff00'}
    const textLines=designCalloutLines(['> [!info] x'],0,textOnly)
    expect(readCalloutDesign(textLines,0)).toEqual(textOnly)
  })
})

describe('Titelschrift',()=>{
  it('hell auf dunklem Grund, dunkel auf hellem',()=>{
    expect(titleTextFor('#2b6cb0')).toBe('#ffffff')
    expect(titleTextFor('#ffff00')).toBe('#1a202c')
  })
})
