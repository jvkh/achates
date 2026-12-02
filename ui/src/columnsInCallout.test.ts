import {describe,expect,it} from 'vitest'
import {annotateSource} from './markdownAnnotations'
import {columnMarkInLine} from './markdownMarkers'
import {calloutHeaderAtLine} from './markdownAnnotations'
import type {ExtendedMarkdownOptions} from './MarkdownCanvasEditor'

// Spalten innerhalb von Callouts, Zitaten, Fußnoten und Listen brauchen eine Spaltenregion im Zeilenmodell, sonst werden sie nicht als Spalten gezeichnet.
const extended:ExtendedMarkdownOptions={indentation:true,headingTabs:false,callouts:true,columns:true,imageExtras:false,alignment:false,superSub:false,ownLineReturn:false,textColors:false,calloutOpenFromTitle:true,calloutOpenFromBelow:true}
const model=(md:string)=>annotateSource(md,{extended,ruleStyles:{equals:'single',hyphens:'single',asterisks:'single'}})

describe('Spalten in Containern',()=>{
  it('Spalten in einem Callout bekommen eine Spaltenregion',()=>{
    const m=model('> [!note]\n> [!col]\n> links\n> [!colbreak]\n> rechts\n> [!colend]\n\nDanach')
    expect(m.columnRegions[1]).toEqual({first:1,last:5,rules:[false,false],segments:[{first:2,last:2},{first:4,last:4}],marks:[1,3]})
  })

  it('Breiten [!col:20] und [!colbreak:80] gelten auch in einem Callout',()=>{
    const m=model('> [!note]\n> [!col:20]\n> links\n> [!colbreak:80]\n> rechts\n> [!colend]')
    expect(m.columnRegions[1]).toMatchObject({widths:[{value:20,unit:'px'},{value:80,unit:'px'}],segments:[{first:2,last:2},{first:4,last:4}]})
  })

  it('Spalten in einem Zitat bekommen eine Spaltenregion',()=>{
    const m=model('> [!quote]\n> [!col]\n> a\n> [!colbreak]\n> b\n> [!colend]')
    expect(m.columnRegions[1]?.segments).toEqual([{first:2,last:2},{first:4,last:4}])
  })

  it('verschachtelte Spalten im Callout bleiben erhalten',()=>{
    const m=model('> [!note]\n> [!col]\n> [!col]\n> a\n> [!colbreak]\n> b\n> [!colend]\n> [!colbreak]\n> c\n> [!colend]')
    expect(m.columnRegions[1]?.segments.length).toBe(2)
    expect(m.columnRegions[2]?.segments.length).toBe(2)
  })
})

describe('[!colend] am Zeilenende nach Text',()=>{
  it('die Textzeile vor [!colend] gehört zur letzten Spalte und belegt keine eigene Zeile',()=>{
    const m=model('[!col]\na\n[!colbreak]\nb [!colend]\n\nDanach')
    expect(m.columnRegions[0]).toEqual({first:0,last:3,rules:[false,false],segments:[{first:1,last:1},{first:3,last:3}],marks:[0,2]})
  })
})

describe('Spaltenmarkierungen mit ">"-Präfix',()=>{
  it('erkennt [!colend] hinter ">" und zählt die Position ab Zeilenanfang',()=>{
    expect(columnMarkInLine('> [!colend]')?.kind).toBe('end')
    expect(columnMarkInLine('>> [!colbreak] Text')).toMatchObject({kind:'break',rest:'Text',restStart:'>> [!colbreak] '.length})
    expect(columnMarkInLine('> normaler Text')).toBeNull()
  })
})

describe('Callout-Kopf nach Spaltenmarkierung',()=>{
  it('liest den Kopf hinter [!col] mit Positionen in der ganzen Zeile',()=>{
    const raw='[!col] >[!example]+ Example'
    const head=calloutHeaderAtLine(raw,false,false,true)
    expect(head).toMatchObject({type:'example',marker:'+',title:'Example'})
    expect(raw.slice(head!.titleStart,head!.titleEnd)).toBe('Example')
  })
  it('liest den Kopf hinter [!colbreak] mit ">>" und Symbol',()=>{
    const raw='> [!colbreak] >>[!note:handshake] Titel'
    expect(calloutHeaderAtLine(raw,false,false,true)).toMatchObject({type:'note',icon:'handshake',title:'Titel'})
  })
  it('ohne Spaltenmarkierung bleibt die Erkennung gleich',()=>{
    expect(calloutHeaderAtLine('> [!note] Text',false,false,true)?.type).toBe('note')
    expect(calloutHeaderAtLine('Text [!note]',false,false,true)).toBeNull()
  })
})

describe('Text hinter einer Spaltenmarkierung',()=>{
  it('Text nach [!colbreak] gehört zur Zeile seiner Spalte, auch in der letzten Spalte mit [!colend]',()=>{
    const m=model('[!col]\ndsadf\n[!colbreak] ddd\n[!colbreak] ddd\n[!colbreak] aaa [!colend]')
    expect(m.columnRegions[0]).toMatchObject({first:0,last:4,segments:[{first:1,last:1},{first:2,last:2},{first:3,last:3},{first:4,last:4}],marks:[0,2,3,4]})
  })
})

describe('Steuercodes vor [!col]',()=>{
  const colored:ExtendedMarkdownOptions={...extended,textColors:true,alignment:true}
  const coloredModel=(md:string)=>annotateSource(md,{extended:colored,ruleStyles:{equals:'single',hyphens:'single',asterisks:'single'}})

  it('Farbmarke vor [!col] in einem Callout bildet trotzdem eine Spaltenregion',()=>{
    const m=coloredModel('> [!note]\n> [!C+:#fafafa:#505050] [!col]\n> links\n> [!colbreak]\n> rechts\n> [!colend]\n\nDanach')
    expect(m.columnRegions[1]).toMatchObject({segments:[{first:2,last:2},{first:4,last:4}],marks:[1,3]})
  })

  it('mehrere Steuercodes hintereinander vor [!col] und [!colend] funktionieren',()=>{
    expect(columnMarkInLine('[!a:center] [!C:red:blue] [!col:200|]')).toMatchObject({kind:'start',rule:true,width:{value:200,unit:'px'},restStart:'[!a:center] [!C:red:blue] [!col:200|]'.length})
    expect(columnMarkInLine('> [!C] [!colend]')?.kind).toBe('end')
    expect(columnMarkInLine('[!C+:red:blue] [!col] Text')).toMatchObject({kind:'start',rest:'Text',restStart:'[!C+:red:blue] [!col] '.length})
  })

  it('Steuercode ohne Spalte bleibt Text der Zeile',()=>{
    expect(columnMarkInLine('[!C:red] Text')).toBeNull()
  })
})

describe('"> >[!colend]" in einer Spalte eines Callouts',()=>{
  it('die Endmarkierung hinter dem Zitat-">" schließt den Abschnitt (Spalte 2 endet vor der Markierungszeile)',()=>{
    const m=model('> [!info]+ Bug\n> [!col:!60] ![g](a.png) \n> [!colbreak|] Spalte 2\n> >[!colend]\n\nDanach')
    const region=m.columnRegions.find(Boolean)!
    expect(region.last).toBe(3)
    expect(region.segments[1]).toEqual({first:2,last:2})
  })
  it('gleiches Ergebnis wie mit einfachem ">" vor [!colend]',()=>{
    const nested=model('> [!info]+ Bug\n> [!col:!60] ![g](a.png) \n> [!colbreak|] Spalte 2\n> >[!colend]\n\nDanach')
    const single=model('> [!info]+ Bug\n> [!col:!60] ![g](a.png) \n> [!colbreak|] Spalte 2\n> [!colend]\n\nDanach')
    expect(nested.columnRegions.find(Boolean)!.segments).toEqual(single.columnRegions.find(Boolean)!.segments)
  })
})

describe('Listeneintrag direkt hinter einer Spaltenmarkierung',()=>{
  it('"[!colbreak] - Text" in einer Callout-Spalte ist ein Listenpunkt wie die Folgezeilen',()=>{
    const m=model('> [!info]+ Firma\n> [!col:!200] ![g](a.png)\n>[!colbreak] - Python\n>- Web\n>[!colend]\n\nDanach')
    const first=m.listLines[2],second=m.listLines[3]
    expect(first).toMatchObject({marker:'•',indent:0,markerIndentLength:1})
    expect(second).toMatchObject({marker:'•'})
    expect(m.listSpanLines[2]).toBe(true)
  })
})
