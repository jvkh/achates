// Zentrale Syntax der Fußnoten. Parser, Editor und Export lesen Definitionen und Verweise nur von hier.
//   Definition: "[^name]: [!C:fg:bg] Text" (am Zeilenanfang, Farbe optional)
//   Verweis:    "[^name]" im Fließtext
// Das Farb-Token hat dieselbe Syntax wie die Textfarben ([!C:fg:bg], [!C+:fg:bg] für Dauerfarbe).

import {COLOR_MARK_RUN_SOURCE} from './markdownMarkers'

// Abstand zwischen hochgestellter Kennung der Definition und dem Text.
export const FOOTNOTE_GAP_PX=8

// Zeile, die mit einer Definition beginnt: Kennung und Rest der Zeile.
export const FOOTNOTE_DEFINITION_LINE=/^\[\^([^\]\s]+)\]:(?:[ \t]+|$)(.*)$/
// Verweis an beliebiger Stelle, am Zeilenanfang geprüft. Ein "]:" direkt danach ist eine fehlerhafte Definition (z. B. "[^1]:Text" ohne Leerzeichen) und bleibt Text.
export const FOOTNOTE_REFERENCE_SOURCE=String.raw`\[\^([^\]\s]+)\](?!:)`
export const FOOTNOTE_REFERENCE=new RegExp(`^${FOOTNOTE_REFERENCE_SOURCE}`)

type FootnoteToken={
  definition:boolean
  index:number       // Beginn des Tokens in der Zeile
  end:number         // Ende des Tokens (exklusiv)
  label:string
  labelStart:number
  labelEnd:number    // Position der schließenden "]"
  colorStart:number  // -1, wenn kein Farb-Token vorhanden ist
  colorEnd:number
  gap:number         // Abstand nach der Kennung in px
  editing:boolean    // Cursor oder Auswahl liegt im Token: dann bleibt der Rohtext sichtbar
}

// Die Kennung, wie sie angezeigt wird, z.B. "1)".
export const footnoteLabelText=(label:string)=>`${label})`

// Farb-Token am Anfang eines Definitionstexts, z.B. "[!c:yellow:white] Text".

// Alle Fußnoten-Token einer Zeile. Ohne Cursor ist kein Token als "editing" markiert.
export function footnoteTokens(line:string,caret:[number,number]|null=null):FootnoteToken[]{
  const tokens:FootnoteToken[]=[]
  const pattern=new RegExp(String.raw`^\[\^([^\]\s]+)]:(?:[ \t]+|$)(${COLOR_MARK_RUN_SOURCE})?|${FOOTNOTE_REFERENCE_SOURCE}`,'gi')
  let match:RegExpExecArray|null
  while((match=pattern.exec(line))){
    const definition=match[1]!==undefined
    const label=definition?match[1]:match[3]
    const index=match.index,end=index+match[0].length
    const labelStart=index+2,labelEnd=labelStart+label.length
    const colorStart=definition&&match[2]?end-match[2].length:-1
    tokens.push({
      definition,index,end,label,labelStart,labelEnd,
      colorStart,colorEnd:colorStart>=0?end:-1,
      gap:definition?FOOTNOTE_GAP_PX:0,
      editing:Boolean(caret&&caret[0]<=end&&caret[1]>=index),
    })
  }
  return tokens
}
