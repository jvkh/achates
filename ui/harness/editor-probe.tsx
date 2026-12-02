// Cursor-Probe: rendert den echten Editor (MarkdownCanvasEditor) mit einer Fixture (?file=name).
import React, {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {MarkdownCanvasEditor} from '../src/MarkdownCanvasEditor'
import '../src/styles.css'

const EXTENDED={indentation:true,headingTabs:false,callouts:true,columns:true,imageExtras:true,alignment:true,superSub:true,ownLineReturn:false,textColors:true,calloutOpenFromTitle:true,calloutOpenFromBelow:true}

function Page(){
  const file=new URLSearchParams(location.search).get('file')||'colimage'
  const [content,setContent]=useState<string|null>(null)
  useEffect(()=>{fetch(`/harness/fixtures/${file}.md`).then(r=>r.text()).then(setContent)},[file])
  if(content===null)return <div>lade…</div>
  return <div style={{width:760,height:600,padding:'8px 0'}}><MarkdownCanvasEditor content={content} split={false} path="harness.md" uploadImage={async f=>({path:f.name,name:f.name})} onOpenNote={()=>{}} onChange={()=>{}} onError={()=>{}} extendedMarkdown={EXTENDED}/></div>
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Page/></React.StrictMode>)
