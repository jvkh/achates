import {beforeAll,describe,expect,it} from 'vitest'
import {COLUMN_MARK_PREFIX_SOURCE,columnMarkOf,isKnownMarkName} from './markdownMarkers'

// Syntax: "[!col]" startet den Abschnitt, "[!colbreak]" jede weitere Spalte. Breite je Spalte an ihrer Markierung: "[!col:W]", "[!colbreak:W]".
// W ohne Zeichen = Pixel, mit "%" = Anteil der Restbreite. "|" an einer Markierung zeichnet eine Trennlinie an ihrer Spalte, "[!col:!…]" erzwingt das Nebeneinander.
const px=(value:number)=>({value,unit:'px'})
const pct=(value:number)=>({value,unit:'%'})
describe('columnMarkOf mit Breiten',()=>{
  it('liest [!col:200] als Start mit Breite der ersten Spalte in Pixel',()=>{
    expect(columnMarkOf('[!col:200]')).toMatchObject({kind:'start',rule:false,width:px(200)})
  })
  it('liest [!col:20%] als Prozent der Restbreite',()=>{
    expect(columnMarkOf('[!col:20%]')).toMatchObject({kind:'start',rule:false,width:pct(20)})
  })
  it('liest [!colbreak:80%] und [!colbreak:200] als Breite der neuen Spalte',()=>{
    expect(columnMarkOf('[!colbreak:80%]')).toEqual({kind:'break',rule:false,width:pct(80),rest:'',restStart:'[!colbreak:80%]'.length})
    expect(columnMarkOf('[!colbreak:200]')).toMatchObject({kind:'break',width:px(200)})
  })
  it('liest [!col] und [!colbreak] ohne Breite',()=>{
    expect(columnMarkOf('[!col]')).toEqual({kind:'start',rule:false,rest:'',restStart:'[!col]'.length})
    expect(columnMarkOf('[!colbreak]')).toEqual({kind:'break',rule:false,rest:'',restStart:'[!colbreak]'.length})
  })
  it('liest | an [!colbreak] als Trennlinie der Spalte, die dort beginnt',()=>{
    expect(columnMarkOf('[!colbreak|]')).toMatchObject({kind:'break',rule:true})
    expect(columnMarkOf('[!colbreak:20%|]')).toMatchObject({kind:'break',rule:true,width:pct(20)})
    expect(columnMarkOf('[!colbreak:20%|] Rechts')).toMatchObject({kind:'break',rule:true,width:pct(20),rest:'Rechts'})
    expect(columnMarkOf('[!colbreak|]Aquise')).toMatchObject({kind:'break',rule:true,rest:'Aquise'})
  })
  it('liest ein | nach der Breite als Trennlinie',()=>{
    expect(columnMarkOf('[!col:200|]')).toMatchObject({kind:'start',rule:true,width:px(200)})
    expect(columnMarkOf('[!col:20%|]')).toMatchObject({kind:'start',rule:true,width:pct(20)})
    expect(columnMarkOf('[!col|]')).toMatchObject({kind:'start',rule:true})
    expect(columnMarkOf('[!col:|]')).toMatchObject({kind:'start',rule:true})
    expect(columnMarkOf('[!col]')).toMatchObject({kind:'start',rule:false})
  })
  it('liest Text nach der Breitenmarkierung als rest',()=>{
    expect(columnMarkOf('[!col:200] Links')).toMatchObject({kind:'start',width:px(200),rest:'Links'})
    expect(columnMarkOf('[!colbreak:20%] Rechts')).toMatchObject({kind:'break',width:pct(20),rest:'Rechts'})
  })
  it('lehnt ungültige Breiten ab (Zeile bleibt Text)',()=>{
    expect(columnMarkOf('[!col:0]')).toBeNull()
    expect(columnMarkOf('[!col:0%]')).toBeNull()
    expect(columnMarkOf('[!colbreak:0]')).toBeNull()
    expect(columnMarkOf('[!col:-5]')).toBeNull()
    expect(columnMarkOf('[!col:20px]')).toBeNull()
    expect(columnMarkOf('[!col:20|80]')).toBeNull()
    expect(columnMarkOf('[!colbreak:20|80]')).toBeNull()
  })
  it('liest [!col:!…] als erzwungen nebeneinander',()=>{
    expect(columnMarkOf('[!col:!200]')).toMatchObject({kind:'start',rule:false,width:px(200),forced:true})
    expect(columnMarkOf('[!col:!20%|]')).toMatchObject({kind:'start',rule:true,width:pct(20),forced:true})
    expect(columnMarkOf('[!col:!]')).toMatchObject({kind:'start',forced:true})
  })
  it('lässt die Markierung ohne ! unverändert ohne forced',()=>{
    expect(columnMarkOf('[!col:200]')).not.toHaveProperty('forced')
    expect(columnMarkOf('[!col]')).not.toHaveProperty('forced')
  })
  it('erkennt Breitenmarkierungen als bekannte Markierung',()=>{
    const flags={alignment:false,textColors:false,columns:true}
    expect(isKnownMarkName('col',flags)).toBe(true)
    expect(isKnownMarkName('col:200',flags)).toBe(true)
    expect(isKnownMarkName('col:20%|',flags)).toBe(true)
    expect(isKnownMarkName('col:!20%|',flags)).toBe(true)
    expect(isKnownMarkName('colbreak',flags)).toBe(true)
    expect(isKnownMarkName('colbreak:80%',flags)).toBe(true)
    expect(isKnownMarkName('col:20|80',flags)).toBe(false)
    expect(isKnownMarkName('col:200',{...flags,columns:false})).toBe(false)
  })
})

let notePreviewHtml:typeof import('./htmlExport').notePreviewHtml
beforeAll(async()=>{
  const g=globalThis as Record<string,unknown>
  g.document??={documentElement:{lang:''},head:{append(){}},fonts:{addEventListener(){}},createElement:(tag:string)=>tag==='template'?{content:{textContent:''},set innerHTML(value:string){this.content.textContent=value.replace(/<[^>]+>/g,'')}}:{getContext(){return null}}}
  g.navigator??={language:'de-DE',languages:['de-DE']}
  g.localStorage??={getItem:()=>null,setItem:()=>{}}
  notePreviewHtml=(await import('./htmlExport')).notePreviewHtml
})

const options={extended:{} as never,ruleStyles:{equals:'line',hyphens:'line',asterisks:'line'} as never,view:{ligatures:false,italicMuted:false,codeHighlighting:false,codeFolding:false}}

describe('Breiten im HTML-Export',()=>{
  it('markiert erzwungene Breiten im Export',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col:!20]\nLinks\n[!colbreak:80]\nRechts\n[!colend]',...options})
    expect(html).toContain('class="md-columns md-columns-forced" style="--md-cols:2;--md-track:20px 80px"')
  })
  it('setzt Pixel-Spuren',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col:20]\nLinks\n[!colbreak:80]\nRechts\n[!colend]',...options})
    expect(html).toContain('<div class="md-columns" style="--md-cols:2;--md-track:20px 80px">')
  })
  it('rechnet Prozent-Spuren aus der Restbreite nach Abzug der Pixel und Zwischenräume',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col:100]\nA\n[!colbreak:80%]\nB\n[!colbreak:20%]\nC\n[!colend]',...options})
    // 2 Zwischenräume à 24px plus 100px fest = 148px abziehen.
    expect(html).toContain('--md-track:100px minmax(0,calc((100% - 148px) * 0.8)) minmax(0,calc((100% - 148px) * 0.2))')
  })
  it('Spalten ohne Breite füllen den Rest (1fr)',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col:100]\nA\n[!colbreak]\nB\n[!colbreak]\nC\n[!colend]',...options})
    expect(html).toContain('style="--md-cols:3;--md-track:100px minmax(0,1fr) minmax(0,1fr)">')
  })
  it('ohne Breiten bleibt die gleiche Breite',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak]\nRechts\n[!colend]',...options})
    expect(html).toContain('style="--md-cols:2">')
    expect(html).not.toContain('--md-track')
  })
  it('die Anzahl der Spalten folgt den Umbrüchen',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col:20]\nA\n[!colbreak:80]\nB\n[!colbreak]\nC\n[!colend]',...options})
    expect(html).toContain('style="--md-cols:3;--md-track:20px 80px minmax(0,1fr)">')
  })
})

// "[!colbreak]" darf direkt Text oder Code ohne Leerzeichen und ohne Zeilenumbruch führen.
describe('Text direkt hinter [!colbreak]',()=>{
  it('liest Text ohne Leerzeichen als Rest der Zeile',()=>{
    const mark=columnMarkOf('[!colbreak]Aquise und')
    expect(mark?.kind).toBe('break')
    expect(mark?.rest).toBe('Aquise und')
    expect(mark?.restStart).toBe('[!colbreak]'.length)
  })
  it('liest Text direkt hinter [!colbreak:W] als Rest der Zeile',()=>{
    expect(columnMarkOf('[!colbreak:20%]Aquise')).toMatchObject({kind:'break',width:pct(20),rest:'Aquise'})
  })
  it('liest Code direkt hinter [!colbreak] als Rest',()=>{
    expect(columnMarkOf('[!colbreak]`code`')?.rest).toBe('`code`')
  })
  it('rendert den Text direkt hinter [!colbreak] in der zweiten Spalte',()=>{
    const o={...options,extended:{columns:true} as never}
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak]Rechts\n[!colend]',...o})
    expect(html).toContain('style="--md-cols:2">')
    expect(html.indexOf('Rechts')).toBeGreaterThan(html.indexOf('Links'))
    expect(html).not.toContain('[!colbreak]')
  })
  it('lässt Steuercodes direkt hintereinander zu',()=>{
    const o={...options,extended:{columns:true} as never}
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col][!colbreak]Erste\n[!colbreak][!colbreak]Dritte\n[!colend]',...o})
    expect(html).toContain('style="--md-cols:4">')
    expect(html).toContain('<p>Erste</p>')
    expect(html).toContain('<p>Dritte</p>')
  })
  it('lässt keinen Rest direkt hinter [!col] und [!colend] zu',()=>{
    expect(columnMarkOf('[!colend]Text')).toBeNull()
    expect(columnMarkOf('[!col]Text')).toBeNull()
    expect(columnMarkOf('[!col:200]Text')).toBeNull()
  })
})

// Callout direkt nach einer Spaltenmarkierung im Zitat: ">>" ist die zweite Ebene, Steuercodes dürfen davor stehen.
describe('Callout nach Spaltenmarkierung im Zitat',()=>{
  const o={...options,extended:{columns:true,callouts:true,textColors:true,alignment:true,indentation:true,calloutOpenFromTitle:true,calloutOpenFromBelow:true} as never}
  it('[!colbreak] >>[!note] beginnt ein Callout in der neuen Spalte, der Text bleibt darin',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'> [!col]\n> Links\n> [!colbreak] >>[!note:handshake] Titel\n>> Text\n> [!colend]',...o})
    expect(html).toMatch(/<div class="md-column"><div class="callout"[^]*Titel[^]*<p>Text<\/p>/)
  })
  it('Steuercodes zwischen Markierung und ">>" lassen das Callout gelten',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'> [!col]\n> Links\n> [!colbreak] [!C:#e28b2f:#fbf0bf] >>[!note:handshake] Titel\n>> Text\n> [!colend]',...o})
    expect(html).toMatch(/<div class="md-column"><div class="callout"[^]*Titel[^]*<p>Text<\/p>/)
  })
  it('das Callout beginnt auch direkt hinter [!col] in der ersten Spalte',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'> [!col] >>[!note:handshake] Titel\n>> Text\n> [!colbreak] Rechts\n> [!colend]',...o})
    expect(html).toMatch(/<div class="md-column"><div class="callout"[^]*Titel[^]*<p>Text<\/p>/)
  })
})

// Regeln: "[!col]" gehört schon zur ersten Spalte; "[!colend]" gehört zur letzten Spalte samt Text davor, alles danach liegt außerhalb.
describe('Spaltenregeln für Callout-Beginn und [!colend]',()=>{
  const o={...options,extended:{columns:true,callouts:true,textColors:true,alignment:true,indentation:true,calloutOpenFromTitle:true,calloutOpenFromBelow:true} as never}
  it('Callout hinter [!col] mit Body aus Zitatzeilen in der ersten Spalte',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col] >[!example]+ Example\n> sdfg\n> dsfgg\n> \n[!colbreak]\n\nsdfg [!colend]',...o})
    expect(html).toMatch(/<div class="md-column"><div class="callout"[^]*Example[^]*<p>sdfg<br>dsfgg<\/p>/)
    // "[!colbreak]" steht allein in seiner Zeile: die neue Spalte beginnt eine Zeile tiefer.
    // Die echte Leerzeile nach dem Umbruch ist eine eigene Leerzeile, zusätzlich zur Markierungszeile.
    expect(html).toMatch(/<div class="md-column"><div class="blank-line"><\/div><div class="blank-line"><\/div><p>sdfg<\/p><\/div><\/div>$/)
  })
  it('Text nach [!colend] in derselben Zeile liegt außerhalb der Spalten',()=>{
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col]\na\n[!colbreak]\nb [!colend] danach',...o})
    expect(html).toContain('<div class="md-column"><div class="blank-line"></div><p>b</p></div></div><p>danach</p>')
  })
})

// Bild direkt hinter einer Spaltenmarkierung in derselben Zeile wird in der Zeichnung als Bild erkannt.
describe('Bild hinter Spaltenmarkierung',()=>{
  const imagePrefix=new RegExp(String.raw`^(?:${COLUMN_MARK_PREFIX_SOURCE})?!\[`)
  it('erkennt Breiten, Umbruch und Ende vor dem Bild',()=>{
    expect(imagePrefix.test('[!col:200] ![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!col:200|] ![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!col:20%] ![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!col:!20%|] ![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!col|] ![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!colbreak] ![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!colbreak:80%] ![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!colend]![x](a.png)')).toBe(true)
    expect(imagePrefix.test('[!col] ![x](a.png)')).toBe(true)
  })
})
