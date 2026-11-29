import {readLeadingMarks} from './markdownMarkers'

export function separateAttachedMarkdownHeadings(markdown:string,flags:{alignment?:boolean;textColors?:boolean}={}){
  // Ein "#" direkt vor der Überschrift gehört zur Überschrift selbst, sonst würde "## Titel" in "#" und "# Titel" zerfallen.
  // Markierungen am Zeilenanfang ("[!a:right] ## Titel") gehören ebenfalls zur Überschrift und bleiben vor dem Umbruch stehen.
  return markdown.split('\n').map(line=>{
    const lead=/^[ \t]*/.exec(line)![0]
    const marks=readLeadingMarks(line.slice(lead.length),{alignment:!!flags.alignment,textColors:!!flags.textColors},()=>true).length
    const head=line.slice(0,lead.length+marks)
    return head+line.slice(head.length).replace(/([^\s>#])([ \t]*#{1,6}[ \t]+(?=\S))/g,'$1\n$2')
  }).join('\n')
}

export function normalizeNbspArtifacts(markdown:string){
  let fence:{char:string;length:number}|null=null
  return markdown.split('\n').map(line=>{
    const fenceMatch=line.match(/^\s*(?:>\s*)?(`{3,}|~{3,})/)
    if(fence){const close=fenceMatch&&fenceMatch[1][0]===fence.char&&fenceMatch[1].length>=fence.length;if(close)fence=null;return line}
    if(fenceMatch){fence={char:fenceMatch[1][0],length:fenceMatch[1].length};return line}
    return line.split(/(`+[^`]*`+)/g).map((part,index)=>index%2?part:part.replace(/(?:&(?:amp;)*nbsp;|&#0*160;|&#x0*a0;)/gi,' ')).join('')
  }).join('\n')
}
