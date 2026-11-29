import {describe,expect,it} from 'vitest'
import {parseNote,type Block,type Inline} from './markdownBlocks'
import type {ExtendedMarkdownOptions} from './MarkdownCanvasEditor'
import {tileInkOf} from './markdownAnnotations'

// Alle Erweiterungen an, damit jede Syntax-Regel geprüft wird.
const extended:ExtendedMarkdownOptions={indentation:true,headingTabs:true,callouts:true,columns:true,imageExtras:true,alignment:true,superSub:true,ownLineReturn:false,textColors:true,calloutOpenFromTitle:true,calloutOpenFromBelow:true}
const opt={extended,ruleStyles:{equals:'double' as const,hyphens:'single' as const,asterisks:'dotted' as const},preserveBlankLines:false,isCssColor:(v:string)=>/^(#[0-9a-f]{3,6}|[a-z]+|rgb\([\d, ]+\))$/i.test(v)}

const parse=(md:string)=>parseNote(md,opt)

// Reiner Text eines Inline-Baums, ohne Auszeichnung.
const plain=(nodes:Inline[]):string=>nodes.map(n=>{
  if(n.kind==='math')return n.tex
  if(n.kind==='text'||n.kind==='code')return n.text
  if(n.kind==='image')return `![${n.alt}]`
  if(n.kind==='wiki')return n.text
  if('children' in n)return plain(n.children)
  return ''
}).join('')

const paragraphs=(blocks:Block[])=>blocks.filter((b):b is Extract<Block,{kind:'paragraph'}>=>b.kind==='paragraph')
const firstText=(md:string)=>{const p=paragraphs(parse(md))[0];return p?plain(p.text):undefined}

describe('eckige Klammern ohne Markierung sind Text',()=>{
  it.each([
    ['[ hallo'],
    ['[hallo'],
    ['a [b] c'],
    ['[!'],
    ['[!x] hallo'],
    ['[!C hallo'],
    ['[!C:red'],
    ['[]'],
  ])('%s',md=>{
    expect(firstText(md)).toBe(md)
  })
})

describe('Ausrichtung [!a:…]',()=>{
  it('gilt für den Absatz und entfernt sich aus dem Text', ()=>{
    const p=paragraphs(parse('[!a:right] Text'))[0]
    expect(p.align).toBe('right')
    expect(plain(p.text)).toBe('Text')
  })
  it('ohne Leerraum danach ist es Text', ()=>{
    expect(firstText('[!a:right]Text')).toBe('[!a:right]Text')
  })
  it('allein am Zeilenende zeigt keinen Markierungstext (leere Zeile ist erlaubt)', ()=>{
    expect(JSON.stringify(parse('[!a:right]'))).not.toContain('[!a')
  })
  it('[!a] beendet eine Dauerausrichtung', ()=>{
    const blocks=parse('[!a:center+] eins\n\nzwei\n\n[!a] drei\n\nvier')
    const ps=paragraphs(blocks)
    expect(ps.map(p=>p.align)).toEqual(['center','center','', ''].slice(0,ps.length))
  })
})

describe('Textfarbe [!C:…]',()=>{
  it('setzt die Farbe für den Absatz', ()=>{
    const p=paragraphs(parse('[!C:red:blue] Text'))[0]
    expect(p.color).toMatchObject({foreground:'red',background:'blue',invalid:false})
    expect(plain(p.text)).toBe('Text')
  })
  it('ungültige Farbe wird als ungültig markiert, nicht als Text', ()=>{
    const p=paragraphs(parse('[!C:notacolor] Text'))[0]
    expect(p.color?.invalid).toBe(true)
  })
  it('Doppelpunkt in rgb(…) trennt nicht falsch', ()=>{
    const p=paragraphs(parse('[!C:rgb(1,2,3):red] Text'))[0]
    expect(p.color).toMatchObject({foreground:'rgb(1,2,3)',background:'red',invalid:false})
  })
  it('[!C] setzt zurück und ist kein Text', ()=>{
    const ps=paragraphs(parse('[!C:red] eins\n\n[!C] zwei'))
    expect(plain(ps[1].text)).toBe('zwei')
    expect(ps[1].color).toBeNull()
  })
})

describe('Links, Bilder, Fußnoten, Auszeichnung',()=>{
  it('Link wird erkannt', ()=>{
    const p=paragraphs(parse('[Text](http://x.de)'))[0]
    expect(p.text[0]).toMatchObject({kind:'link',href:'http://x.de'})
  })
  it('Link mit Klammer im Text', ()=>{
    expect(firstText('[a [b] c](http://x.de)')).toBe('a [b] c')
  })
  it('Bild wird erkannt, Klammer davor bleibt Text', ()=>{
    const p=paragraphs(parse('[x ![alt](pic.png)'))[0]
    expect(plain(p.text)).toBe('[x ![alt]')
  })
  it('Escape verhindert Link', ()=>{
    expect(firstText('\\[a](b)')).toBe('[a](b)')
  })
  it('Fett und Kursiv', ()=>{
    const p=paragraphs(parse('**fett** und *kursiv*'))[0]
    expect(p.text.map(n=>n.kind==='format'?n.tag:'t')).toEqual(['strong','t','em'])
  })
  it('Fußnotendefinition ist ein eigener Block', ()=>{
    const blocks=parse('[^1]: Notiz\n\tweiter')
    expect(blocks.some(b=>b.kind==='footnote'&&b.label==='1')).toBe(true)
  })
  it('Fußnotenverweis im Text ist kein Link', ()=>{
    const p=paragraphs(parse('Text[^1] weiter'))[0]
    expect(p.text.some(n=>n.kind==='link')).toBe(false)
  })
})

describe('Blöcke',()=>{
  it('Überschrift', ()=>{
    const h=parse('## Titel')[0]
    expect(h).toMatchObject({kind:'heading',level:2})
  })
  it('Tab nach # rückt den Titel ein, wenn die Option an ist', ()=>{
    const h=parse('#\tTitel')[0]
    expect(h).toMatchObject({kind:'heading',level:1,tabs:1})
    if(h.kind==='heading')expect(plain(h.text)).toBe('Titel')
    const twice=parse('##\t\tTitel')[0]
    expect(twice).toMatchObject({kind:'heading',tabs:2})
  })
  it('Tab nach # bleibt ohne Option Markierung', ()=>{
    const off={...opt,extended:{...extended,headingTabs:false}}
    const h=parseNote('#\tTitel',off)[0]
    expect(h).toMatchObject({kind:'heading',tabs:0})
    if(h.kind==='heading')expect(plain(h.text)).toBe('Titel')
  })
  it('Aufgabenliste', ()=>{
    const l=parse('- [ ] offen\n- [x] fertig')[0]
    expect(l.kind).toBe('list')
    if(l.kind==='list')expect(l.items.map(i=>i.check)).toEqual([' ','x'])
  })
  it('Codeblock: Markierung im Code bleibt Code', ()=>{
    const c=parse('```\n[!a:right] Text\n```')[0]
    expect(c).toMatchObject({kind:'code',source:'[!a:right] Text'})
  })
  it('Tabelle mit eckigen Klammern in Zellen', ()=>{
    const t=parse('| a | [b] |\n|---|---|\n| [!C:red] x | [ |')[0]
    expect(t.kind).toBe('table')
    if(t.kind==='table'){
      expect(plain(t.head[1])).toBe('[b]')
      expect(plain(t.rows[0][0])).toBe('x')
    }
  })
  it('Zitat mit Callout-Kopf', ()=>{
    const c=parse('> [!note] Titel\n> Inhalt')[0]
    expect(c.kind).toBe('callout')
    if(c.kind==='callout')expect(c.type).toBe('note')
  })
})

describe('Zeile nur mit Ausrichtungsmarke ist eine Leerzeile',()=>{
  const withBlank={...opt,preserveBlankLines:true}
  it('wird mit erhaltenen Leerzeilen als blank-Block gerendert',()=>{
    const blocks=parseNote('Eins\n\n[!a]\n\nZwei',withBlank)
    expect(blocks.filter(b=>b.kind==='blank')).toHaveLength(3)
  })
})

describe('Spalten [!col], [!colbreak], [!colend]',()=>{
  type Columns=Extract<Block,{kind:'columns'}>
  const columnsOf=(md:string)=>parse(md).find((b):b is Columns=>b.kind==='columns')

  it('teilt den Abschnitt an jedem Umbruch in eine Spalte',()=>{
    const block=columnsOf('[!col]\nlinks\n[!colbreak]\nrechts\n[!colend]')
    expect(block?.columns.length).toBe(2)
    expect(paragraphs(block!.columns[0]).map(p=>plain(p.text))).toEqual(['links'])
    expect(paragraphs(block!.columns[1]).map(p=>plain(p.text))).toEqual(['rechts'])
  })

  it('[!col|] und [!colbreak|] zeichnen je eine Trennlinie an ihrer Spalte, ohne "|" keine',()=>{
    expect(columnsOf('[!col]\na\n[!colend]')?.rules).toEqual([false])
    expect(columnsOf('[!col|]\na\n[!colbreak]\nb\n[!colend]')?.rules).toEqual([true,false])
    expect(columnsOf('[!col]\na\n[!colbreak|]\nb\n[!colbreak]\nc\n[!colend]')?.rules).toEqual([false,true,false])
    expect(columnsOf('[!col|]\na\n[!colbreak]\nb\n[!colbreak]\nc\n[!colend]')?.columns.length).toBe(3)
  })

  it('ein Abschnitt ohne Umbruch ist eine Spalte, [!col:0] bleibt Text',()=>{
    expect(columnsOf('[!col]\nA\n[!colend]')?.columns.length).toBe(1)
    expect(columnsOf('[!col:0]\nA\n[!colend]')).toBeUndefined()
    expect(columnsOf('[!col]\nA\n[!colbreak]\nB\n[!colend]')?.columns.length).toBe(2)
  })

  it('Umbrüche ohne Abschnitt und Markierungen im Text bleiben Text',()=>{
    expect(columnsOf('[!colbreak]\nA')).toBeUndefined()
    expect(columnsOf('[!colend]')).toBeUndefined()
    expect(columnsOf('Text [!colbreak] mehr')).toBeUndefined()
  })

  it('jeder Umbruch ist eine Spalte mehr',()=>{
    const block=columnsOf('[!col]\na\n[!colbreak]\nb\n[!colbreak]\nc\n[!colend]')
    expect(block?.columns.length).toBe(3)
  })

  it('ein Umbruch am Ende lässt eine leere Spalte stehen',()=>{
    const block=columnsOf('[!col]\na\n[!colbreak]\n[!colend]')
    expect(block?.columns.length).toBe(2)
    expect(block?.columns[1]).toEqual([])
  })

  it('Code-Blöcke werden nicht nach Markierungen durchsucht',()=>{
    const block=columnsOf('[!col]\n```\n[!colbreak]\n[!colend]\n```\n[!colend]')
    expect(block?.columns.length).toBe(1)
    expect(block?.columns[0].map(b=>b.kind)).toEqual(['code'])
  })

  it('verschachtelte Abschnitte bleiben in ihrer Spalte',()=>{
    const block=columnsOf('[!col]\n[!col]\na\n[!colbreak]\nb\n[!colend]\n[!colbreak]\nc\n[!colend]')
    expect(block?.columns.length).toBe(2)
    const inner=block!.columns[0].find((b):b is Columns=>b.kind==='columns')
    expect(inner?.columns.length).toBe(2)
    expect(paragraphs(block!.columns[1]).map(p=>plain(p.text))).toEqual(['c'])
  })

  it('ohne [!colend] reicht der Abschnitt bis zum Ende',()=>{
    const block=columnsOf('[!col]\na\n[!colbreak]\nb')
    expect(block?.columns.length).toBe(2)
    expect(block?.span.end).toBe('[!col]\na\n[!colbreak]\nb'.length)
  })

  it('merkt sich die Markierungszeilen für den Editor',()=>{
    const block=columnsOf('[!col]\na\n[!colbreak]\nb\n[!colend]')
    expect(block?.marks.map(m=>m.kind)).toEqual(['start','break','end'])
    expect(block?.marks[1].start).toBe('[!col]\na\n'.length)
  })

  it('trennt einen Absatz vor der Markierung',()=>{
    const blocks=parse('Vorher\n[!col]\na\n[!colend]')
    expect(blocks[0].kind).toBe('paragraph')
    expect(blocks[1].kind).toBe('columns')
  })
})

describe('Spaltenmarkierungen mit Text dahinter',()=>{
  type Columns=Extract<Block,{kind:'columns'}>
  const columnsOf=(md:string)=>parse(md).find((b):b is Columns=>b.kind==='columns')
  it('[!colend] Text: der Text ist ein Block nach dem Abschnitt',()=>{
    const blocks=parse('[!col]\nlinks\n[!colbreak]\nrechts\n[!colend] Danach Text')
    expect(blocks.map(b=>b.kind)).toEqual(['columns','paragraph'])
    expect(paragraphs([blocks[1]]).map(p=>plain(p.text))).toEqual(['Danach Text'])
    expect(blocks[0].span.end).toBe('[!col]\nlinks\n[!colbreak]\nrechts\n[!colend]'.length)
  })
  it('[!colend] ohne Leerzeichen zählt nicht als Markierung',()=>{
    expect(columnsOf('[!col]\na\n[!colend]Text')?.marks.map(m=>m.kind)).toEqual(['start'])
  })
  it('[!col] Text: der Text ist die erste Zeile der ersten Spalte',()=>{
    const block=columnsOf('[!col] Oben\na\n[!colbreak]\nb\n[!colend]')
    expect(block?.columns.length).toBe(2)
    expect(paragraphs(block!.columns[0]).map(p=>plain(p.text))).toEqual(['Oben\na'])
  })
  it('[!colbreak] Text: der Text ist die erste Zeile der nächsten Spalte',()=>{
    const block=columnsOf('[!col]\na\n[!colbreak] Neu\nb\n[!colend]')
    expect(paragraphs(block!.columns[1]).map(p=>plain(p.text))).toEqual(['Neu\nb'])
  })
  it('[!col] direkt gefolgt von Bild oder Steuermarkierung',()=>{
    const block=columnsOf('[!col]![img](a.png)\na\n[!colbreak][!C:red] b\n[!colend]')
    expect(block?.marks.map(m=>m.kind)).toEqual(['start','break','end'])
    expect(block?.columns.length).toBe(2)
    expect(paragraphs(block!.columns[0]).map(p=>plain(p.text))).toEqual(['![img]\na'])
  })
  it('[!colend] am Zeilenende nach Text schließt den Abschnitt ohne eigene Zeile',()=>{
    const block=columnsOf('[!col]\nlinks\n[!colbreak]\nletzte Zeile [!colend]')
    expect(block?.marks.map(m=>m.kind)).toEqual(['start','break','end'])
    expect(paragraphs(block!.columns[1]).map(p=>plain(p.text))).toEqual(['letzte Zeile'])
    expect(block!.span.end).toBe('[!col]\nlinks\n[!colbreak]\nletzte Zeile [!colend]'.length)
  })
  it('[!colend] am Zeilenende in einem Callout: die Folgezeile bleibt im Callout',()=>{
    const blocks=parse('> [!example] Titel\n> [!col]\n> a\n> [!colbreak]\n> 1. Spalte [!colend]\n> jhkjh kl')
    expect(blocks.map(b=>b.kind)).toEqual(['callout'])
    const callout=blocks[0] as Extract<Block,{kind:'callout'}>
    expect(callout.children.map(b=>b.kind)).toEqual(['columns','paragraph'])
    expect(paragraphs(callout.children).map(p=>plain(p.text))).toEqual(['jhkjh kl'])
  })
  it('die äußere Dauerfarbe färbt Absätze im inneren Callout weiterhin nicht',()=>{
    const blocks=parse('> [!note] Spaltentest\n> [!C+:#fafafa:#505050] \n>> [!note] Test\n>> asdfadf\n> ')
    const inner=(blocks[0] as Extract<Block,{kind:'callout'}>).children.find((b):b is Extract<Block,{kind:'callout'}>=>b.kind==='callout')!
    expect(paragraphs(inner.children).every(p=>p.color===null)).toBe(true)
  })
  it('Dauerfarbe im Callout-Körper ist die Umgebung des Callouts (auch ohne Kopffarbe)',()=>{
    const blocks=parse('> [!todo] Titel\n> [!C+:#fafafa:#505050] [!col]\n> a\n> [!colbreak]\n> b [!colend]')
    const callout=blocks[0] as Extract<Block,{kind:'callout'}>
    expect(callout.environment?.background).toBe('#505050')
  })
  it('Kachel: Rahmenfarbe ist die Textfarbe des Titels, sonst die Textfarbe davor',()=>{
    // isCssColorValue braucht CSS.supports (im Browser vorhanden, unter Node nicht): für diesen Test ein Stub.
    const g=globalThis as Record<string,unknown>,hadCss='CSS' in g
    g.CSS={supports:(_property:string,value:string)=>/^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(value)}
    const colors={...opt,extended:{...opt.extended,textColors:true}}
    const titled=parseNote('> [!tile] [!C:#c0392b:#fbf0bf] Titel\n> Text',colors)[0] as Extract<Block,{kind:'callout'}>
    expect(tileInkOf(titled)).toBe('#c0392b')
    const colored=parseNote('[!C+:#2a5bb8] Vorher\n> [!tile] Titel\n> Text',colors)[1] as Extract<Block,{kind:'callout'}>
    expect(tileInkOf(colored)).toBe('#2a5bb8')
    const plain=parseNote('> [!tile] Titel\n> Text',colors)[0] as Extract<Block,{kind:'callout'}>
    expect(tileInkOf(plain)).toBe('')
    if(!hadCss)delete g.CSS
  })
  it('[!tile] ist ein Callout ohne Symbol und Farbe',()=>{
    const callout=parse('> [!tile] Titel\n> Text')[0] as Extract<Block,{kind:'callout'}>
    expect(callout.type).toBe('tile')
    expect(callout.icon).toBe('')
    expect(callout.title.map(node=>node.kind==='text'?node.text:'').join('')).toBe('Titel')
  })
  it('[!col] Text ohne Umbruch: der Text ist die einzige Spalte',()=>{
    expect(columnsOf('[!col] Text\nA\n[!colend]')?.columns.length).toBe(1)
  })
  it('ohne "Spalten erlauben" sind die Markierungen Text',()=>{
    const off={...opt,extended:{...extended,columns:false}}
    expect(parseNote('[!col]\nlinks\n[!colbreak]\nrechts\n[!colend]',off).some(b=>b.kind==='columns')).toBe(false)
  })
})
