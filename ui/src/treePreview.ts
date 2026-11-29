// Vorschau einer Notiz im Dateibaum: die erste inhaltliche Zeile als reiner Text.
// Achates-Markierungen und Callout-Köpfe kommen aus markdownMarkers, Fußnoten-Verweise aus footnoteTokens.
// Die übrigen Entfernungen betreffen Markdown allgemein (Links, Auszeichnung, Code), nicht Achates.

import {ANY_MARK_SOURCE, TASK_BOX_MARK_SOURCE} from './markdownMarkers'
import {FOOTNOTE_REFERENCE_SOURCE} from './footnoteTokens'

const TREE_PREVIEW_LENGTH=160
// Im Dateibaum verschwinden alle [!…]-Token, auch ohne folgenden Leerraum, damit keine Steuercodes stehen bleiben.
const MARKS=new RegExp(ANY_MARK_SOURCE,'gi')
const FOOTNOTE_REFERENCES=new RegExp(FOOTNOTE_REFERENCE_SOURCE,'g')
// Zeilenzeichen am Anfang: Überschrift, Zitat, Liste, Aufgabe. Wird wiederholt, weil Zitate verschachtelt sein können.
const BLOCK_PREFIX=new RegExp(String.raw`^(?:#{1,6}[ \t]+|>[ \t]?|[-+*][ \t]+(?:${TASK_BOX_MARK_SOURCE}[ \t]+)?|\d+[.)][ \t]+)`)
const FENCE=/^(`{3,}|~{3,})/
// Trennlinien und Tabellen-Trennzeilen ohne Text.
const RULE_OR_TABLE_DELIMITER=/^(?:[-*_:|\s])+$/

function plainText(line:string){
  let text=line.trim(),previous=''
  while(text!==previous){previous=text;text=text.replace(BLOCK_PREFIX,'')}
  return text
    .replace(MARKS,' ')
    .replace(FOOTNOTE_REFERENCES,' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g,' ')
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g,'$2')
    .replace(/\[\[([^\]]*)\]\]/g,'$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g,'$1')
    .replace(/<https?:\/\/[^>]*>|https?:\/\/\S+/gi,' ')
    .replace(/<\/?[a-z][^>]*>/gi,' ')
    .replace(/`([^`]*)`/g,'$1')
    .replace(/(\*{1,3}|_{1,3}|~~|==)(?=\S)(.+?)(?<=\S)\1/g,'$2')
    .replace(/\\(.)/g,'$1')
    .replace(/\|/g,' ')
    .replace(/\s+/g,' ')
    .trim()
}

// Die ersten inhaltlichen Zeilen als reiner Text, höchstens maxLines Stück. Codeblöcke werden übersprungen.
export function notePreviewLines(head:string,maxLines:number):string[]{
  const lines:string[]=[]
  let inFence=false
  for(const line of head.split('\n')){
    if(lines.length>=maxLines)break
    const trimmed=line.trim()
    if(FENCE.test(trimmed)){inFence=!inFence;continue}
    if(inFence||!trimmed||RULE_OR_TABLE_DELIMITER.test(trimmed))continue
    const text=plainText(trimmed)
    if(text)lines.push(text.slice(0,TREE_PREVIEW_LENGTH))
  }
  return lines
}

export function notePreviewText(head:string){
  return notePreviewLines(head,1)[0]??''
}
