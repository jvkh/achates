// Entwurfs-Harness: rendert den Viewer mit einer Fixture (?file=name) und allen Erweiterungen, für Screenshots.
import React, {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {MarkdownCanvasViewer} from '../src/MarkdownCanvasEditor'
import '../src/styles.css'

const EXTENDED={indentation:true,headingTabs:false,callouts:true,columns:true,imageExtras:true,alignment:true,superSub:true,ownLineReturn:false,textColors:true,calloutOpenFromTitle:true,calloutOpenFromBelow:true}

function Page(){
  const file=new URLSearchParams(location.search).get('file')||'nested'
  const [content,setContent]=useState<string|null>(null)
  useEffect(()=>{fetch(`/harness/fixtures/${file}.md`).then(r=>r.text()).then(setContent)},[file])
  if(content===null)return <div>lade…</div>
  return <div style={{width:760,padding:'8px 0'}}><MarkdownCanvasViewer content={content} path="harness.md" onChange={()=>{}} onOpenNote={()=>{}} extendedMarkdown={EXTENDED} initialFoldedKeys={location.search.includes('folded')?undefined:undefined}/></div>
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Page/></React.StrictMode>)
