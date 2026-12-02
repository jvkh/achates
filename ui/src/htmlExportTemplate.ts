import {getLanguage} from './i18n'

// Interne Vorlage für den HTML-Export: Stylesheet und Skript werden nicht pro Export erzeugt.
// Farben und Abstände entsprechen dem hellen Theme aus styles.css und der Leseansicht.

export function escapeHtml(value:string){return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}

const EXPORT_STYLE=`
:root{--ink:#20283a;--muted:#858da0;--faint:#aab1bf;--line:#ecedf3;--surface:#fff;--bg:#f5f7fb;--accent:#5065df;--code:#f3f5f9}
*{box-sizing:border-box}
html,body{margin:0;color:var(--ink)}
body{font-family:'DM Sans',system-ui,sans-serif;font-size:16px;line-height:1.6;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased}
.note-body{max-width:900px;min-height:100vh;margin:0 auto;padding:28px 28px 96px;overflow-wrap:break-word}
.note-body>:first-child{margin-top:0}
/* Gliederung links neben dem Text; nur wenn der Rand dafür breit genug ist, sonst entfällt sie. */
.note-outline{display:none}
@media (min-width:1280px){.note-outline{display:block;position:fixed;top:28px;left:16px;width:170px;max-height:calc(100vh - 56px);overflow-y:auto;font-size:13px;line-height:1.4}}
.note-outline-title{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin-bottom:8px}
.note-outline ul{margin:0;padding:0;list-style:none}
.note-outline li{margin:0 0 4px;padding-left:calc(var(--depth,0) * 10px)}
.note-outline a{color:var(--ink);text-decoration:none;display:block;overflow-wrap:anywhere}
.note-outline a:hover{color:var(--accent)}
h1,h2,h3,h4,h5,h6{line-height:1.25;font-weight:700;margin:0}
h1{font-size:2em}
h2{font-size:1.75em}
h3{font-size:1.5em}
h4{font-size:1.25em}
h5{font-size:1.125em}
h6{font-size:1em}
/* Einrückung eines Absatzes: Text am Listenbeginn (--text-x) plus Tab-/Leerzeichen-Einrückung (--indent). */
p{margin:0;margin-left:calc(var(--text-x,0em) + var(--indent,0em))}
/* Links, Durchstreichungen und Kennungen nehmen die Dauerfarbe des Blocks (--fg), sonst ihre Standardfarbe. */
a{color:var(--fg,var(--accent))}
strong{font-weight:700}
del{color:var(--fg,var(--muted))}
sup,sub{font-size:.75em;line-height:0}
sup{vertical-align:super}
sub{vertical-align:sub}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;background:var(--code);padding:.1em .35em;border-radius:4px}
ul,ol{margin:0;padding-left:0;list-style:none}
/* Textbeginn eines Eintrags wie im Editor: Aufzählungszeichen bzw. Nummer stehen in einer festen Spalte davor. */
ul{--text-x:1em}
ol{--text-x:calc(var(--num-digits,1) * 1ch + .6em)}
li.task{--text-x:calc(13px + .5em)}
li>ul,li>ol{margin-left:1.6em}
li>p{margin-top:.25em;margin-bottom:.25em}
li{margin:.15em 0;list-style-position:inside}
li.task,li.numbered{list-style:none}
p[style],blockquote[style],.blank-line[style]{margin-top:0;margin-bottom:0;margin-left:-1em;margin-right:-1em;padding-left:1em;padding-right:1em}
/* Überschriften: die Fläche reicht 1rem (= Grundschrift) über den Text hinaus, nicht 1em der Überschrift; sonst ragt die große Schrift über den Seitenrand. */
h1[style],h2[style],h3[style],h4[style],h5[style],h6[style]{margin-top:0;margin-bottom:0;margin-left:-1rem;margin-right:-1rem;padding-left:1rem;padding-right:1rem}
p[style]{padding-left:calc(1em + var(--text-x,0em) + var(--indent,0em))}
li[style]{margin-top:0;margin-bottom:0;margin-left:-1em;padding-left:1em;margin-right:-1em;padding-right:1em}
/* Im Callout gilt die Callout-Textregel: Farbflächen bleiben im Inhaltsbereich und die Textkante bleibt gleich. */
.callout-content p[style],.callout-content h1[style],.callout-content h2[style],.callout-content h3[style],.callout-content h4[style],.callout-content h5[style],.callout-content h6[style],.callout-content blockquote[style],.callout-content .blank-line[style]{margin-left:0;margin-right:0;padding-left:0;padding-right:0}
.callout-content p[style]{padding-left:calc(var(--text-x,0em) + var(--indent,0em))}
.callout-content li[style]{margin-left:0;padding-left:0;margin-right:0;padding-right:0}
.band{margin:0 -1em;padding:0 1em}
.band>.callout,.band>.code-block{margin:0}
/* Dauerfarbe um eine Tabelle: 8px Fläche über und unter der Tabelle wie im Editor. */
.band.band-table{padding:8px 1em}
.band.band-table>.table-wrap{margin:0}
/* Im Callout bleibt die Dauerfarbe im Inhaltsbereich: sonst ragt das Band 16px über den Inhalt und überdeckt den Rahmen des äußeren Callouts. Der Text bleibt an derselben Kante. */
.callout-content .band{margin:0;padding:0}
.callout-content .band.band-table{padding:8px 0}
/* Trennlinie: die Zeile hat die Höhe einer Textzeile, die Linie sitzt mittig. */
.rule-row{height:1.6em;display:flex;align-items:center}
/* Spalten "[!col]": nebeneinander im Raster. "|" an einer Markierung ([!col|], [!colbreak|]) zeichnet eine Linie an der rechten Kante genau dieser Spalte (Klasse md-column-rule). Auf schmalen Bildschirmen untereinander: dann liegt die Linie unter der Spalte. Die Linien sind absolut positioniert und kosten keine Höhe. */
/* Wie im Editor: 24px Zwischenraum (COLUMN_GAP), alle Spalten gleich breit; die Trennlinie liegt mittig im Zwischenraum. */
.md-columns{display:grid;grid-template-columns:var(--md-track,repeat(var(--md-cols,2),minmax(0,1fr)));column-gap:24px;margin:.5em 0}
.md-column{position:relative;min-width:0}
.md-column.md-column-rule::after{content:'';position:absolute;top:0;bottom:0;right:-12px;width:0;border-right:1px solid color-mix(in srgb,var(--ink) 18%,transparent)}
.md-columns.md-columns-forced{grid-template-columns:var(--md-track,repeat(var(--md-cols,2),minmax(0,1fr)));column-gap:24px}.md-columns.md-columns-forced .md-column+.md-column{padding-top:0}
.md-columns.md-columns-forced .md-column.md-column-rule::after{top:0;bottom:0;left:auto;right:-12px;width:0;height:auto;border-top:0;border-right:1px solid color-mix(in srgb,var(--ink) 18%,transparent)}
@media (max-width:640px){.md-columns{grid-template-columns:minmax(0,1fr);column-gap:0}.md-column+.md-column{padding-top:.5em}.md-column.md-column-rule::after{top:auto;bottom:0;left:0;right:0;width:auto;height:0;border-right:0;border-top:1px solid color-mix(in srgb,var(--ink) 18%,transparent)}}
.list-num{display:inline-block;min-width:calc(var(--num-digits,1) * 1ch + .6em)}
.list-bullet{display:inline-block;min-width:1em}
.li-cont{display:inline-block;width:var(--text-x,0em)}
.line-indent{display:inline-block}
.italic-muted{color:var(--fg,#70798a)}
.blank-line{height:1.6em}
.math-display{margin:.5em 0;overflow-x:auto;overflow-y:hidden}
/* Mermaid-Diagramm: zentriert, bei Bedarf horizontal scrollbar. */
.mermaid-diagram{margin:.5em 0;overflow-x:auto;overflow-y:hidden}
.mermaid-diagram .mermaid{text-align:center}
.table-wrap{margin:.5em 0;overflow-x:auto}
table{border-collapse:collapse}
th,td{border:1px solid #aeb4be;padding:7px 9px;vertical-align:top}
th{background:#e5e7eb;font-weight:700;text-align:left}
li.task input{margin:0 .5em 0 0;vertical-align:middle;accent-color:var(--accent);cursor:pointer}
li.task input:disabled{cursor:default}
/* Farbmarkierung im Fließtext: die Fläche reicht über die volle Zeilenhöhe (1.6), damit mehrzeilige Markierungen ohne Lücke zusammenhängen. */
.color-mark{padding:.2em 0;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.wiki-link,.internal-link{color:var(--fg,var(--accent));border-bottom:1px dotted currentColor}
/* Sprunglinks auf Überschriften sind echte Links und brauchen keine Punktlinie. */
a.internal-link{border-bottom:0;text-decoration:none}
a.internal-link:hover{text-decoration:underline}
img{display:block;max-width:100%;height:auto;margin:0;border-radius:4px}
img.img-left{margin-left:0;margin-right:auto}
img.img-center{margin-left:auto;margin-right:auto}
img.img-right{margin-left:auto;margin-right:0}
iframe.export-document{display:block;border:0;border-radius:6px;background:#525659}
iframe.export-document.img-left{margin-left:0;margin-right:auto}
iframe.export-document.img-center{margin-left:auto;margin-right:auto}
iframe.export-document.img-right{margin-left:auto;margin-right:0}
.missing-image{color:#c85757;font-style:italic}
blockquote{margin:0;padding-left:12px;border-left:3px solid #c9cfdc;color:#4a5366}
hr.rule{flex:1;border:0;margin:0;border-top:1px solid var(--ink)}
hr.rule-double{border-top:4px double var(--ink)}
hr.rule-single{border-top:1px solid var(--ink)}
hr.rule-dashed{border-top:1px dashed var(--ink)}
hr.rule-dotted{border-top:1px dotted var(--ink)}
/* Klapppfeile stehen wie im Editor links neben der Box, außerhalb des Rahmens; deshalb hat die Box kein overflow:hidden mehr und die Kopfzeilen runden sich selbst. */
.code-block{margin:0;border:1px solid var(--line);border-radius:8px;background:var(--code)}
.code-head{position:relative;display:flex;align-items:center;gap:8px;padding:5px 10px;font-size:11px;color:var(--muted);background:#eceff5;border-radius:7px 7px 0 0;user-select:none}
.code-block.is-collapsed .code-head{border-radius:7px}
.code-lang{text-transform:lowercase}
.chevron{display:inline-block;width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg);transition:transform .15s}
.code-arrow{position:absolute;left:var(--arrow-left,-22px);top:calc(50% - 5px)}
/* Nur der eigene Pfeil: Kindelemente mit eigenem Pfeil dürfen nicht von der Kopfzeile des Elternblocks beeinflusst werden. */
.code-block.is-collapsed>.code-head>.code-arrow{transform:rotate(-45deg)}
.code-block[data-fold=""]>.code-head>.code-arrow{display:none}
.code-arrow{cursor:pointer}
/* Fußnote: Klapprahmen ohne Kopfzeile; die hochgestellte Kennung steht am Textanfang und bestimmt die Einrückung. */
/* Rahmen wie im Editor: Standardfarbe #aeb4be, Ecken mit 7px Radius. */
.footnote{position:relative;margin:0;border:1px solid #aeb4be;border-radius:7px;padding:8px 14px}
/* 2px Rahmeninset je Seite wie im Editor: zwei Rahmen haben 4px Abstand. Der Abstand liegt im Slot, damit eine Dauerfarbe ihn ausfüllt. */
.footnote-slot{padding:2px 0}
.footnote-body{padding-left:var(--fn-indent,1.6em)}
.footnote-body>:first-child{margin-top:0}
.footnote-body>:last-child{margin-bottom:0}
/* Der erste Absatz beginnt am Boxrand (hängende Einrückung): die Kennung füllt --fn-indent, jede weitere Zeile beginnt an der Textkante. */
.footnote .footnote-first{margin:0 0 0 calc(-1*var(--fn-indent,1.6em));padding:0 0 0 var(--fn-indent,1.6em);text-indent:calc(-1*var(--fn-indent,1.6em))}
/* text-indent des Absatzes wird vererbt; ohne Zurücksetzen würde die Kennung um die volle Einrückung nach links aus dem Kasten rutschen. */
.footnote-lead{display:inline-block;width:var(--fn-indent,1.6em);text-indent:0}
.footnote-label{font-size:.75em;vertical-align:super;line-height:0;color:var(--fg,var(--muted));cursor:pointer;user-select:none}
.footnote-arrow{position:absolute;top:10px;left:var(--arrow-left,-22px);cursor:pointer}
/* Unsichtbare Klickfläche um den Pfeil, damit er sich wie ein Button treffen lässt. */
.footnote-arrow::after,.code-arrow::after,.callout-arrow::after{content:'';position:absolute;inset:-8px}
.footnote.is-collapsed .footnote-arrow{transform:rotate(-45deg)}
.footnote.is-collapsed .footnote-body{max-height:1.6em;overflow:hidden}
.footnote.is-collapsed .footnote-first{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* Farbiger Codeblock: innerer Rahmen in der Textfarbe um den Code, Kopf mit Abstand zum äußeren Rahmen. */
/* Farbiger Rahmen wie im Editor: Abstand oben und unten 11px, seitlich 8px. */
.code-block.framed{padding:11px 8px;background-clip:padding-box}
.code-block.framed .code-head{border-radius:3px}
.code-block.framed pre{background:var(--code)}
/* Dauerfarbe wie im Editor: Band liegt bündig mit der Absatzfarbe der Zeile darüber (1em außerhalb des Textbereichs, im Callout am Inhaltsbereich), der Rahmen sitzt 8px darin; unten 8px Abstand. Ohne Rahmen liegt der Codeblock 11px oben und unten im Band. */
.code-band{margin:0 -1em;padding:0 1em 8px}
.code-band.plain{padding:11px 1em 19px}
.callout-content .code-band{margin:0 0 0 6px}
.callout-content .code-band>.code-block{margin-left:0}
.code-block pre{margin:0;padding:12px 14px;overflow:auto;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre}
.code-block pre code{background:none;padding:0;font-size:inherit}
.code-block.is-collapsed pre{display:none}
/* position:relative: der Schatten liegt über einem direkt folgenden Block mit Hintergrund (sonst fehlt er unterhalb der Box). */
.callout{position:relative;margin:0;border-radius:6px;background:var(--callout-fill,rgba(53,164,214,.1));background-clip:padding-box;border:1px solid color-mix(in srgb,var(--callout-accent,#718096) 55%,transparent)}
/* Symbol und Klapppfeil bleiben in der ersten Zeile, auch wenn der Titel umbricht. */
.callout-title{position:relative;display:flex;align-items:flex-start;gap:8px;padding:8px 12px;font-size:.9em;font-weight:600;color:var(--callout-ink,var(--ink));user-select:none;background:var(--callout-title,color-mix(in srgb,var(--callout-accent,#718096) 22%,white));border-radius:5px 5px 0 0}
.callout.is-collapsed>.callout-title{border-radius:5px}
.callout-icon{color:var(--callout-icon,var(--callout-accent,#718096));width:1.1em;text-align:center}
.callout-icon svg{width:1em;height:1em;vertical-align:-.15em}
.callout-title-text{flex:1;min-width:0}
.callout-title-text>p{margin:0}
.callout-arrow{position:absolute;left:var(--arrow-left,-22px);top:calc(8px + .8em - 5px)}
.callout.is-collapsed>.callout-title .callout-arrow{transform:rotate(-45deg)}
.callout[data-fold=""]>.callout-title>.callout-arrow{display:none}
.callout-arrow{cursor:pointer}
.callout-content{padding:4px 14px 8px}
/* Verschachtelte Codeblöcke und Fußnoten rücken um 22px ein, damit ihr Klapppfeil links im Callout bleibt; Callouts setzen dasselbe im Inline-Stil. */
.callout-content .code-block,.callout-content .footnote{margin-left:22px}
.callout-content>:first-child{margin-top:.2em}
.callout-content>:last-child{margin-bottom:0}
.callout.is-collapsed>.callout-content{display:none}
.hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-section,.hljs-link{color:#cf222e}
.hljs-built_in,.hljs-type,.hljs-class .hljs-title{color:#953800}
.hljs-string,.hljs-regexp,.hljs-addition{color:#0a3069}
.hljs-comment,.hljs-quote,.hljs-deletion{color:#6e7781;font-style:italic}
.hljs-number,.hljs-symbol,.hljs-bullet{color:#0550ae}
.hljs-title,.hljs-title.function_{color:#8250df}
.hljs-attr,.hljs-attribute,.hljs-variable,.hljs-template-variable{color:#116329}
.hljs-meta,.hljs-meta .hljs-keyword{color:#6e7781}
.hljs-name,.hljs-tag{color:#116329}
@media print{.note-outline{display:none}body{background:#fff}.note-body{box-shadow:none;padding:0}}
`

// Klappt Callouts und Codeblöcke auf und zu; Kopfzeilen sind die Elemente mit aria-expanded.
const EXPORT_SCRIPT=`
(function(){
  // Vorschau in der Übersicht (iframe): Scrollen und Klick (öffnet die Seite) bleiben; Links, Auswahl, Kopieren und alle übrigen Ereignisse sind gesperrt.
  if(window.top!==window.self){
    var previewStyle=document.createElement('style');previewStyle.textContent='a{pointer-events:none}html,body{user-select:none;-webkit-user-select:none}';document.head.appendChild(previewStyle);
    window.addEventListener('click',function(event){event.preventDefault();event.stopImmediatePropagation();window.parent.postMessage('achates-open','*')},true);
    ['dblclick','auxclick','mousedown','mouseup','selectstart','copy','cut','paste','contextmenu','dragstart','drop','keydown','keyup','keypress'].forEach(function(type){
      window.addEventListener(type,function(event){event.preventDefault();event.stopImmediatePropagation()},true)
    });
  }
  function foldable(el){return !!el&&el.hasAttribute('data-fold')&&el.getAttribute('data-fold')!==''}
  // Klappgriff: der Pfeil (direktes Kindelement bei Fußnoten, sonst in der Kopfzeile); Fußnoten haben zusätzlich die Kennung mit data-fold-head.
  function head(el){for(var i=0;i<el.children.length;i++){if(el.children[i].hasAttribute('aria-expanded'))return el.children[i]}return el.querySelector('.chevron[aria-expanded],[data-fold-head]')}
  function setFolded(el,folded){el.classList.toggle('is-collapsed',folded);var h=head(el);if(h)h.setAttribute('aria-expanded',String(!folded))}
  function toggle(el){setFolded(el,!el.classList.contains('is-collapsed'))}
  document.addEventListener('click',function(event){
    var target=event.target
    if(!target||!target.closest)return
    // Nur der Pfeil (bzw. die Fußnotenkennung) klappt; ein Klick auf Titel oder Kopfzeile tut nichts.
    var h=target.closest('.chevron[aria-expanded],[data-fold-head]')
    var box=h&&h.closest('[data-fold]')
    if(box&&foldable(box)&&(head(box)===h||h.hasAttribute('data-fold-head')))toggle(box)
  })
  document.addEventListener('keydown',function(event){
    if(event.key!=='Enter'&&event.key!==' ')return
    var t=event.target
    if(t&&t.getAttribute&&t.getAttribute('role')==='button'&&(t.hasAttribute('aria-expanded')||t.hasAttribute('data-fold-head'))){event.preventDefault();t.click()}
  })
})()
`

// footer wird vor dem schließenden body-Tag eingefügt (z. B. ein Zurück-Button); diagramScript lädt Mermaid nur bei Bedarf.
export function exportDocument(title:string,fontCss:string,outline:string,body:string,footer='',diagramScript=''){
  return `<!doctype html>
<html lang="${getLanguage()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${fontCss}
${EXPORT_STYLE}
</style>
</head>
<body>
${outline}
<main class="note-body">${body}</main>
<script>
${EXPORT_SCRIPT}
</script>
${diagramScript}
${footer}
</body>
</html>
`
}
