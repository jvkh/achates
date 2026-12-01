import {beforeAll,describe,expect,it} from 'vitest'

// htmlExport lädt die Oberfläche (i18n) und braucht dafür ein document; ohne DOM-Umgebung reicht ein Stub für den Import.
let notePreviewHtml:typeof import('./htmlExport').notePreviewHtml
beforeAll(async()=>{
  const g=globalThis as Record<string,unknown>
  g.document??={documentElement:{lang:''},head:{append(){}},fonts:{addEventListener(){}},createElement:(tag:string)=>tag==='template'?{content:{textContent:''},set innerHTML(value:string){this.content.textContent=value.replace(/<[^>]+>/g,'')}}:{getContext:()=>null,style:{}}}
  g.navigator??={language:'de-DE',languages:['de-DE']}
  g.localStorage??={getItem:()=>null,setItem:()=>{}}
  notePreviewHtml=(await import('./htmlExport')).notePreviewHtml
})

const options={extended:{} as never,ruleStyles:{equals:'line',hyphens:'line',asterisks:'line'} as never,view:{ligatures:false,italicMuted:false,codeHighlighting:false,codeFolding:false}}
// Wie in der App: Spalten und Callouts sind eingeschaltet. Mit leeren Optionen wird Text hinter einer Markierung verschluckt.
const columnOptions={...options,extended:{indentation:true,headingTabs:false,callouts:true,columns:true,imageExtras:false,alignment:false,superSub:false,ownLineReturn:false,textColors:false,calloutOpenFromTitle:true,calloutOpenFromBelow:true} as never}

const tileOptions={...columnOptions,extended:{indentation:true,headingTabs:false,callouts:true,columns:true,imageExtras:false,alignment:false,superSub:false,ownLineReturn:false,textColors:true,calloutOpenFromTitle:true,calloutOpenFromBelow:true} as never}

describe('notePreviewHtml', () => {
  it('Kachel: ohne Symbol und ohne Fläche', () => {
    const html=notePreviewHtml({notePath:'c.md',markdown:'> [!tile] Titel\n> Text',...tileOptions})
    expect(html).toContain('--callout-fill:transparent')
    expect(html).not.toContain('class="callout-icon"')
  })

  it('Kachel ohne Textfarbe nimmt die Schriftfarbe des Themas', () => {
    const html=notePreviewHtml({notePath:'c.md',markdown:'> [!tile] Titel\n> Text',...tileOptions})
    expect(html).toContain('--callout-accent:var(--ink)')
  })

  it('rendert Spalten nebeneinander, jede Spalte mit ihrem Inhalt', () => {
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak]\nRechts\n[!colend]\n\nDanach',...options})
    expect(html).toContain('<div class="md-columns" style="--md-cols:2">')
    // "[!col]" und "[!colbreak]" stehen allein in ihrer Zeile: jede Spalte beginnt eine Zeile tiefer (Leerzeile davor).
    expect(html).toMatch(/<div class="md-column"><div class="blank-line"><\/div><p>Links<\/p><\/div><div class="md-column"><div class="blank-line"><\/div><p>Rechts<\/p><\/div>/)
    expect(html).not.toContain('[!colbreak]')
    expect(html).toContain('Danach')
  })

  it('"[!colend]" allein in seiner Zeile erzeugt eine Leerzeile nach den Spalten', () => {
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak]\nRechts\n[!colend]\nDanach',...columnOptions})
    expect(html).toMatch(/<\/div><\/div><div class="blank-line"><\/div><p>Danach<\/p>$/)
  })

  it('Text direkt hinter "[!colend]" erzeugt keine Leerzeile', () => {
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak]\nRechts\n[!colend] Danach',...columnOptions})
    expect(html).toMatch(/<\/div><\/div><p>Danach<\/p>$/)
  })

  it('Text vor "[!colend]" in derselben Zeile erzeugt keine Leerzeile', () => {
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak]\nRechts [!colend]\nDanach',...columnOptions})
    expect(html).toMatch(/<\/div><\/div><p>Danach<\/p>$/)
  })

  it('Text direkt hinter "[!col]" bleibt in der Kopfzeile, ohne Leerzeile davor', () => {
    const extended={indentation:true,headingTabs:false,callouts:true,columns:true,imageExtras:false,alignment:false,superSub:false,ownLineReturn:false,textColors:false,calloutOpenFromTitle:true,calloutOpenFromBelow:true} as never
    const html=notePreviewHtml({notePath:'c.md',markdown:'[!col] links\n[!colbreak] rechts [!colend]',...options,extended})
    expect(html).toMatch(/<div class="md-column"><p>links<\/p><\/div><div class="md-column"><p>rechts<\/p><\/div>/)
  })

  it('setzt die Trennlinien-Klasse nur an der Spalte mit "|"', () => {
    const plain=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak]\nRechts\n[!colend]',...options})
    const ruled=notePreviewHtml({notePath:'c.md',markdown:'[!col|]\nLinks\n[!colbreak]\nRechts\n[!colend]',...options})
    const ownRule=notePreviewHtml({notePath:'c.md',markdown:'[!col]\nLinks\n[!colbreak|]\nRechts\n[!colend]',...options})
    expect(plain).toContain('<div class="md-columns" style="--md-cols:2"><div class="md-column">')
    expect(ruled).toContain('<div class="md-columns" style="--md-cols:2"><div class="md-column md-column-rule">')
    // Jede Markierungszeile allein ist eine Leerzeile in ihrer Spalte.
    expect(ownRule).toMatch(/<div class="md-column"><div class="blank-line"><\/div><p>Links<\/p><\/div><div class="md-column md-column-rule"><div class="blank-line"><\/div><p>Rechts/)
  })

  it('rendert Überschrift, Auszeichnung und Liste als HTML', () => {
    const html=notePreviewHtml({notePath:'a/b.md',markdown:'# Titel\n\nEin **fett** Text\n\n- Eins\n- Zwei',...options})
    expect(html).toMatch(/<h1[^>]*>Titel<\/h1>/)
    expect(html).toMatch(/<strong>fett<\/strong>|<b>fett<\/b>/)
    expect(html).toMatch(/<li>(<span class="list-bullet"[^>]*>•<\/span>)?Eins<\/li>/)
  })

  it('entfernt Links zu Text und verweist Bilder auf die App', () => {
    const html=notePreviewHtml({notePath:'b.md',markdown:'Siehe [Ziel](https://example.com) und ![Bild](.images/pic.png)',...options})
    expect(html).not.toContain('<a ')
    expect(html).toContain('Ziel')
    expect(html).toContain('src="/api/image?path=')
    expect(html).toContain(encodeURIComponent('.images/pic.png'))
    expect(html).not.toContain('data-vault-src')
  })

  it('escaped Markup im Text', () => {
    const html=notePreviewHtml({notePath:'a.md',markdown:'<script>x</script>',...options})
    expect(html).not.toContain('<script>')
  })

  it('macht [+] und [-] in HTML nicht anklickbar, [ ] und [x] bleiben anklickbar', () => {
    const html=notePreviewHtml({notePath:'t.md',markdown:'- [x] offen\n- [+] fest erledigt\n- [-] fest offen',...options})
    expect(html).toMatch(/<input type="checkbox" checked> offen/)
    expect(html).toMatch(/<input type="checkbox" checked disabled> fest erledigt/)
    expect(html).toMatch(/<input type="checkbox" disabled> fest offen/)
  })

  it('zeigt Video mit Steuerleiste und Audio mit Playerelementen über die App', () => {
    const html=notePreviewHtml({notePath:'m.md',markdown:'![Film](.images/film.mp4)\n\n![Lied](.images/lied.mp3)',...options})
    expect(html).toMatch(/<video src="\/api\/image\?path=[^"]*" controls preload="metadata"/)
    expect(html).toMatch(/<audio src="\/api\/image\?path=[^"]*" controls preload="metadata"/)
    expect(html).toContain('src="/api/image?path=' + encodeURIComponent('.images/film.mp4') + '"')
    expect(html).not.toContain('<img')
  })
})

describe('Überschriften-Ausrichtung im Export', () => {
  const extended = {alignment: true} as never
  it('behält eine Ausrichtungsmarke vor der Überschrift in derselben Zeile', () => {
    expect(notePreviewHtml({notePath: 'c.md', markdown: '[!a:right] ## Rechts', ...options, extended})).toContain('<h2 id="rechts" style="text-align:right">Rechts</h2>')
    expect(notePreviewHtml({notePath: 'c.md', markdown: '[!a:center+] # Dauer', ...options, extended})).toContain('<h1 id="dauer" style="text-align:center">Dauer</h1>')
  })
})
