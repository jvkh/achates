import {renderNoteDocument, safeDecode, safeFileName, type LinkResolver} from './htmlExport'
import {escapeHtml} from './htmlExportTemplate'
import {getLanguage, t} from './i18n'
import {itemLabel, type ReaderTreeItem} from './readerIndex'
import {headingSlug} from './workspaceDialogs'
import {createZip} from './zipArchive'

type RenderOptions=Omit<Parameters<typeof renderNoteDocument>[0],'title'|'notePath'|'markdown'>
export type FolderExportNote={path:string;title:string;tags:string[];markdown:string}

const isRoot=(note:FolderExportNote)=>note.tags.some(tag=>tag.trim().toLocaleLowerCase()==='root')
const dirOf=(path:string)=>path.includes('/')?path.slice(0,path.lastIndexOf('/')):''
const stemOf=(path:string)=>path.split('/').pop()!.replace(/\.md$/i,'')
const byTitle=(a:FolderExportNote,b:FolderExportNote)=>a.title.localeCompare(b.title,'de')

// Baum aus den exportierten Notizen. Das Inhaltsverzeichnis nutzt nur diesen Baum, damit jeder Link im ZIP ein Ziel hat.
// Ordner zuerst, danach alphabetisch.
function exportTree(notes:FolderExportNote[]):ReaderTreeItem[]{
  const root:ReaderTreeItem[]=[],folders=new Map<string,ReaderTreeItem>()
  const childrenOf=(dir:string):ReaderTreeItem[]=>{
    if(!dir)return root
    const known=folders.get(dir)
    if(known)return known.children!
    const folder:ReaderTreeItem={type:'folder',name:dir.split('/').pop()!,path:dir,children:[]}
    folders.set(dir,folder)
    childrenOf(dirOf(dir)).push(folder)
    return folder.children!
  }
  for(const note of notes)childrenOf(dirOf(note.path)).push({type:'note',name:note.path.split('/').pop()!,path:note.path,title:note.title,tags:note.tags})
  const sort=(items:ReaderTreeItem[]):ReaderTreeItem[]=>{
    items.sort((a,b)=>(a.type==='folder'?0:1)-(b.type==='folder'?0:1)||itemLabel(a).localeCompare(itemLabel(b),'de'))
    for(const item of items)if(item.children)sort(item.children)
    return items
  }
  return sort(root)
}

// Markdown-Ziel für einen Link von der Notiz "from" zur Notiz "target" (beide ordnerrelativ). linksFor löst es wieder auf.
// Klammern werden kodiert, weil sie das Markdown-Ziel sonst beenden.
function markdownHrefFrom(from:string,target:string){
  const ups='../'.repeat(dirOf(from)?dirOf(from).split('/').length:0)
  const segments=target.replace(/\.md$/i,'').split('/').map(part=>encodeURIComponent(part).replace(/[()]/g,char=>`%${char.charCodeAt(0).toString(16).toUpperCase()}`))
  return `${ups}${segments.join('/')}.md`
}

// Löst "a/b/../c.md" relativ zum Ordner der Notiz auf; null, wenn der Pfad den Exportordner verlässt.
function joinNotePath(base:string,relative:string){
  const parts:string[]=[]
  for(const part of [...base.split('/'),...relative.split('/')]){
    if(!part||part==='.')continue
    if(part==='..'){if(!parts.length)return null;parts.pop()}
    else parts.push(part)
  }
  return parts.join('/')
}

// Relativer Link von der Ausgabedatei der Notiz "from" zur Ausgabedatei "to" unter files/.
function relativeHref(from:string,to:string,fragment=''){
  const ups=Array.from({length:dirOf(from)?dirOf(from).split('/').length:0},()=>'..')
  const segments=to.replace(/\.md$/i,'').split('/').map(encodeURIComponent)
  const href=[...ups,...segments].join('/')+'.html'
  return fragment?`${href}#${headingSlug(safeDecode(fragment))}`:href
}

// Link auf eine Datei unter files/ aus dem Index im Wurzelverzeichnis.
const indexHref=(path:string)=>`files/${path.replace(/\.md$/i,'').split('/').map(encodeURIComponent).join('/')}.html`

function linksFor(notePath:string,notes:FolderExportNote[]):LinkResolver{
  const byPath=new Map(notes.map(note=>[note.path,note]))
  return {
    href(href){
      const hash=href.indexOf('#')
      const pathPart=safeDecode(hash>=0?href.slice(0,hash):href).trim()
      const fragment=hash>=0?href.slice(hash+1):''
      if(!pathPart)return null
      const joined=joinNotePath(dirOf(notePath),pathPart)
      const target=joined&&byPath.get(/\.md$/i.test(joined)?joined:`${joined}.md`)
      return target?relativeHref(notePath,target.path,fragment):null
    },
    wiki(target){
      const hash=target.indexOf('#')
      const name=(hash>=0?target.slice(0,hash):target).trim().replace(/\.md$/i,'')
      const fragment=hash>=0?target.slice(hash+1).trim():''
      if(!name)return fragment?relativeHref(notePath,notePath,fragment):null
      // Wie im Programm: ein exakter Pfad gewinnt, sonst der Notizname; bei Gleichstand zählt der Ordner der verlinkenden Notiz.
      const key=name.toLocaleLowerCase()
      const exact=notes.find(note=>note.path.replace(/\.md$/i,'').toLocaleLowerCase()===key)
      const sameName=notes.filter(note=>stemOf(note.path).toLocaleLowerCase()===key)
      const found=exact??sameName.find(note=>dirOf(note.path)===dirOf(notePath))??sameName[0]
      return found?relativeHref(notePath,found.path,fragment):null
    },
  }
}

function redirectHtml(title:string,target:string){
  const href=escapeHtml(target)
  return `<!doctype html>
<html lang="${getLanguage()}">
<head>
<meta charset="utf-8">
<meta http-equiv="refresh" content="0; url=${href}">
<link rel="canonical" href="${href}">
<title>${escapeHtml(title)}</title>
<script>location.replace(${JSON.stringify(target)})</script>
</head>
<body>
<p>${t('Weiter zu')} <a href="${href}">${escapeHtml(title)}</a></p>
</body>
</html>
`
}

const INDEX_STYLE=`
:root{color-scheme:light dark;--bg:#f4f5f8;--surface:#ffffff;--text:#1b2030;--muted:#6b7286;--accent:#4a68e8;--accent-soft:rgba(74,104,232,.12);--border:rgba(27,32,48,.08);--shadow:0 1px 2px rgba(16,24,40,.05),0 6px 20px rgba(16,24,40,.06)}
@media (prefers-color-scheme:dark){:root{--bg:#0e1117;--surface:#161b25;--text:#e6e9f2;--muted:#8a93a8;--accent:#8fa3ff;--accent-soft:rgba(143,163,255,.14);--border:rgba(255,255,255,.07);--shadow:0 1px 2px rgba(0,0,0,.35),0 6px 20px rgba(0,0,0,.3)}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:1040px;margin:0 auto;padding:64px 24px 80px}
.eyebrow{display:inline-block;margin:0 0 14px;padding:4px 10px;border-radius:999px;background:var(--accent-soft);color:var(--accent);font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
h1{margin:0;font-size:clamp(30px,4.5vw,44px);line-height:1.1;letter-spacing:-.025em;font-weight:750}.meta{margin:10px 0 0;color:var(--muted)}
.toolbar{margin:32px 0 24px}
.search{display:block;width:100%;padding:13px 18px;border:1px solid var(--border);border-radius:14px;background:var(--surface);box-shadow:var(--shadow);color:var(--text);font:inherit;outline:none;transition:border-color .15s,box-shadow .15s}
.search::placeholder{color:var(--muted)}
.search:focus{border-color:var(--accent);box-shadow:0 0 0 4px var(--accent-soft)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px;margin:0;padding:0;list-style:none}
.card{position:relative;display:flex;flex-direction:column;height:100%;overflow:hidden;border:1px solid var(--border);border-radius:18px;background:var(--surface);box-shadow:var(--shadow);transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}
.card:hover{transform:translateY(-3px);border-color:var(--accent);box-shadow:0 12px 30px rgba(16,24,40,.12)}
.card:focus-within{outline:2px solid var(--accent);outline-offset:3px}
.card-preview{position:relative;z-index:2;flex:1 0 auto;min-height:160px;margin:4px 0 0;overflow:hidden;border:1px solid var(--border);border-radius:12px;background:#fff}
.card-preview iframe{position:absolute;top:0;left:0;width:1000px;height:600px;border:0;transform-origin:0 0;background:#fff}
.card-body{display:flex;flex-direction:column;gap:6px;flex:1;padding:14px 18px 16px}
.card-title{margin:0;font-size:17px;font-weight:650;line-height:1.3}
.card-title a{color:inherit;text-decoration:none}
.card-title a::after{content:"";position:absolute;inset:0;z-index:1;border-radius:18px}
.card-path{margin:0;color:var(--muted);font-size:13px}
.card-arrow{align-self:flex-end;margin-top:auto;padding-top:6px;color:var(--accent);font-size:18px;opacity:0;transform:translateX(-4px);transition:opacity .18s,transform .18s}
.card:hover .card-arrow{opacity:1;transform:none}
.empty{margin:40px 0 0;padding:32px;border:1px dashed var(--border);border-radius:16px;color:var(--muted);text-align:center}
.grid li[hidden]{display:none}
@media (max-width:560px){.wrap{padding:40px 16px 56px}.grid{grid-template-columns:1fr}}
`

// Skript der Übersicht; Texte werden beim Export übersetzt und als JSON-Strings eingesetzt.
const indexScript=()=>`
(()=>{
  const input=document.getElementById('search');
  const items=Array.from(document.querySelectorAll('.grid > li'));
  const count=document.getElementById('count');
  const empty=document.getElementById('empty');
  const total=items.length;
  // Vorschau: die 1000 px breite Seite wird auf die Breite der Kachel skaliert.
  const fitPreviews=()=>document.querySelectorAll('.card-preview').forEach(box=>{
    const frame=box.firstElementChild;
    const scale=box.clientWidth/1000;
    frame.style.transform='scale('+scale+')';
    frame.style.height=(box.clientHeight/scale)+'px';
  });
  fitPreviews();
  window.addEventListener('resize',fitPreviews);
  // Klick auf eine Vorschau öffnet die zugehörige Seite; die Vorschau meldet den Klick per postMessage.
  window.addEventListener('message',e=>{
    if(e.data!=='achates-open')return;
    const frame=Array.from(document.querySelectorAll('.card-preview iframe')).find(f=>f.contentWindow===e.source);
    if(frame)location.href=frame.getAttribute('src');
  });
  const pages=(n)=>n===1?${JSON.stringify(t('Seite'))}:${JSON.stringify(t('Seiten'))};
  input?.addEventListener('input',()=>{
    const query=input.value.trim().toLocaleLowerCase();
    let shown=0;
    for(const item of items){
      const match=!query||item.dataset.search.includes(query);
      item.hidden=!match;
      if(match)shown++;
    }
    empty.hidden=shown>0;
    count.textContent=query?${JSON.stringify(t('{shown} von {total} {pages}'))}.replace('{shown}',shown).replace('{total}',total).replace('{pages}',pages(total)):${JSON.stringify(t('{total} {pages}'))}.replace('{total}',total).replace('{pages}',pages(total));
  });
})();
`

// Datum im Format dd.mm.yyyy.
function formatDate(date:Date){
  const two=(n:number)=>String(n).padStart(2,'0')
  return `${two(date.getDate())}.${two(date.getMonth()+1)}.${date.getFullYear()}`
}

function indexDocument(title:string,listed:FolderExportNote[]){
  const exportedOn=formatDate(new Date())
  const cards=listed.map(note=>{
    const folder=dirOf(note.path).split('/').filter(Boolean).join(' / ')
    const search=`${note.title} ${folder}`.toLocaleLowerCase()
    const href=escapeHtml(indexHref(note.path))
    return `<li data-search="${escapeHtml(search)}"><article class="card"><div class="card-body"><h2 class="card-title"><a href="${href}">${escapeHtml(note.title)}</a></h2><div class="card-preview" aria-hidden="true"><iframe src="${href}" title="" loading="lazy" tabindex="-1"></iframe></div>${folder?`<p class="card-path">${escapeHtml(folder)}</p>`:''}<span class="card-arrow" aria-hidden="true">→</span></div></article></li>`
  }).join('')
  const pages=listed.length===1?t('Seite'):t('Seiten')
  const body=listed.length
    ? `<div class="toolbar"><input id="search" class="search" type="search" placeholder="${t('Seiten suchen …')}" aria-label="${t('Seiten suchen')}"></div><ul class="grid">${cards}</ul><p id="empty" class="empty" hidden>${t('Keine Treffer.')}</p>`
    : `<p class="empty">${t('Keine Seiten vorhanden.')}</p>`
  return `<!doctype html>
<html lang="${getLanguage()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<style>${INDEX_STYLE}</style>
</head>
<body>
<main class="wrap">
<span class="eyebrow">${escapeHtml(`achates Export - ${exportedOn}`)}</span>
<h1>${escapeHtml(title)}</h1>
<p class="meta"><span id="count">${listed.length} ${pages}</span></p>
${body}
</main>
${listed.length?`<script>${indexScript()}</script>`:''}
</body>
</html>
`
}

// Exportiert alle Notizen eines Ordners (rekursiv) als ZIP: index.html plus files/ mit den HTML-Seiten.
// Index: alle Root-Seiten; ist es genau eine, leitet index.html direkt dorthin weiter. Ohne Root-Seite
// stehen die Notizen direkt im Ordner (ohne Unterordner) in der Liste.
export async function exportFolderAsHtml(folder:{path:string;title:string;notes:FolderExportNote[];options:RenderOptions}){
  const prefix=`${folder.path}/`
  // Alle Pfade ordnerrelativ, damit die Verlinkung innerhalb des ZIP stimmt.
  const notes=folder.notes.map(note=>({...note,path:note.path.startsWith(prefix)?note.path.slice(prefix.length):note.path}))
  const roots=notes.filter(isRoot).sort(byTitle)
  const listed=roots.length?roots:notes.filter(note=>!note.path.includes('/')).sort(byTitle)
  // Inhaltsverzeichnisse zeigen nur exportierte Notizen; ihre Links funktionieren, weil alle Seiten im ZIP liegen.
  const tree=exportTree(notes)

  // Bei genau einer Root-Seite leitet index.html nur weiter; dort gibt es keine Übersicht zum Zurückkehren.
  const hasOverview=roots.length!==1&&listed.length>0
  const files:Array<{name:string;data:string}>=[]
  for(const [index,note] of notes.entries()){
    // Zurück zur index.html nur, wenn die Übersicht Links enthält; die Tiefe bestimmt der Weg aus files/.
    const depth=dirOf(note.path).split('/').filter(Boolean).length+1
    const backHref=hasOverview?`${'../'.repeat(depth)}index.html`:undefined
    // Bilder liegen im Vault-Wurzelverzeichnis (.images); deshalb der volle Vault-Pfad für die Bildauflösung, Links bleiben ordnerrelativ.
    const indexExport={tree,href:(target:string)=>markdownHrefFrom(note.path,target)}
    const html=await renderNoteDocument({...folder.options,title:note.title,notePath:folder.notes[index].path,markdown:note.markdown,backHref,index:indexExport},linksFor(note.path,notes))
    files.push({name:`files/${note.path.replace(/\.md$/i,'')}.html`,data:html})
  }

  const folderName=folder.path.split('/').pop()||folder.title
  const index=roots.length===1
    ? redirectHtml(roots[0].title,indexHref(roots[0].path))
    : indexDocument(folderName,listed)

  const blob=createZip([{name:'index.html',data:index},...files])
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url
  link.download=`${safeFileName(folderName)}.zip`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(()=>URL.revokeObjectURL(url),60_000)
}
