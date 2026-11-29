import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import python from 'highlight.js/lib/languages/python'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import bash from 'highlight.js/lib/languages/bash'
import sql from 'highlight.js/lib/languages/sql'
import yaml from 'highlight.js/lib/languages/yaml'
import markdown from 'highlight.js/lib/languages/markdown'
import diff from 'highlight.js/lib/languages/diff'
import php from 'highlight.js/lib/languages/php'

for(const [name,language] of Object.entries({javascript,typescript,json,python,css,xml,bash,sql,yaml,markdown,diff,php}))hljs.registerLanguage(name,language)

const aliases:Record<string,string>={js:'javascript',jsx:'javascript',ts:'typescript',tsx:'typescript',py:'python',html:'xml',sh:'bash',shell:'bash',yml:'yaml',md:'markdown'}
function normalizeCodeLanguage(info:string){const requested=info.trim().split(/\s+/,1)[0]?.toLowerCase()||'';return aliases[requested]||requested}
export function highlightCode(source:string,info:string){const language=normalizeCodeLanguage(info);if(!language||!hljs.getLanguage(language))return source.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');try{return hljs.highlight(source,{language,ignoreIllegals:true}).value}catch{return source}}

const lightColors:Record<string,string>={comment:'#8792a5',quote:'#8792a5',keyword:'#9854b8',selectorTag:'#9854b8',literal:'#9854b8',string:'#18865e',attr:'#18865e',templateTag:'#18865e',number:'#ba6f18',builtIn:'#ba6f18',title:'#326ac3',function:'#326ac3',type:'#b45d26',name:'#b45d26',meta:'#9a5c38',regexp:'#18865e',symbol:'#326ac3',variable:'#326ac3',subst:'#326ac3',params:'#326ac3',property:'#326ac3',operator:'#626a78',punctuation:'#626a78',addition:'#18865e',deletion:'#c43d48'}
const darkColors:Record<string,string>={...lightColors,comment:'#8792a5',quote:'#8792a5',keyword:'#d6a0f2',selectorTag:'#d6a0f2',literal:'#d6a0f2',string:'#8dd9ad',attr:'#8dd9ad',templateTag:'#8dd9ad',number:'#f0bb77',builtIn:'#f0bb77',title:'#9dbbff',function:'#9dbbff',type:'#e09a71',name:'#e09a71',meta:'#e09a71',regexp:'#8dd9ad',symbol:'#9dbbff',variable:'#9dbbff',subst:'#9dbbff',params:'#9dbbff',property:'#9dbbff',operator:'#a6afc2',punctuation:'#a6afc2',addition:'#8dd9ad',deletion:'#ff858d'}
function tokenColor(className:string,dark:boolean,language:string){const classes=className.split(/\s+/);const colorMap=dark?darkColors:lightColors;if(language==='yaml'&&classes.includes('hljs-attr'))return colorMap.property;for(const key of ['comment','quote','keyword','selector-tag','literal','string','attr','template-tag','number','built_in','title','function','type','name','meta','regexp','symbol','variable','subst','params','property','operator','punctuation','addition','deletion'])if(classes.includes(`hljs-${key}`)){const camel=key.replace(/-([a-z])/g,(_,letter:string)=>letter.toUpperCase()).replace(/_([a-z])/g,(_,letter:string)=>letter.toUpperCase());return colorMap[camel]}return undefined}

// Jeder Paint färbt alle Codeblöcke neu; bei unverändertem Text und Schema ist das Ergebnis dasselbe, daher merken wir es uns.
const colorCache=new Map<string,Array<string|undefined>|undefined>()
const COLOR_CACHE_LIMIT=64
export function codeLineColors(source:string,info:string,dark=false):Array<string|undefined>|undefined{
  const key=`${dark?1:0}|${info}\u0000${source}`
  if(colorCache.has(key))return colorCache.get(key)
  const colors=codeLineColorsUncached(source,info,dark)
  if(colorCache.size>=COLOR_CACHE_LIMIT)colorCache.delete(colorCache.keys().next().value as string)
  colorCache.set(key,colors)
  return colors
}
function codeLineColorsUncached(source:string,info:string,dark=false):Array<string|undefined>|undefined{
  const language=normalizeCodeLanguage(info);if(!language||!hljs.getLanguage(language))return undefined
  try{
    if(language==='php'){
      const colors:Array<string|undefined>=Array(source.length),palette=dark?darkColors:lightColors,pattern=/<\?(?:php|=)?|\?>|\/\*[\s\S]*?\*\/|\/\/[^\n]*|\#(?!\[)[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\$[A-Za-z_][\w]*|\b(?:int|integer|float|double|string|bool|boolean|void|iterable|object|callable|never|mixed|resource|numeric|scalar|array)\b|\b(?:strlen|count|sizeof|array_map|array_filter|array_merge|array_keys|array_values|in_array|is_array|is_string|is_int|is_bool|is_null|json_encode|json_decode|var_dump|print_r|sprintf|explode|implode|substr|strpos|str_replace|preg_match|file_get_contents|file_put_contents)\b|\b(?:abstract|and|as|break|case|catch|class|clone|const|continue|declare|default|die|do|echo|else|elseif|empty|endfor|endforeach|endif|endswitch|endwhile|enum|eval|exit|extends|false|final|finally|fn|for|foreach|function|global|if|implements|include|include_once|instanceof|insteadof|interface|isset|list|match|namespace|new|null|or|print|private|protected|public|readonly|require|require_once|return|self|static|switch|throw|trait|true|try|unset|use|var|while|xor|yield)\b|\b[A-Za-z_][\w]*(?=\s*\()|\b\d+(?:\.\d+)?\b|\?->|->|::|=>|===|!==|==|!=|<=|>=|\?\?|\+\+|--|\.=|[+*/%!=<>.&|^~-]+|[{}()[\];,.?:]/gi;let token:RegExpExecArray|null
      while((token=pattern.exec(source))){const value=token[0],lower=value.toLowerCase(),typeWords=/^(?:int|integer|float|double|string|bool|boolean|void|iterable|object|callable|never|mixed|resource|numeric|scalar|array)$/i,builtinFunctions=/^(?:strlen|count|sizeof|array_map|array_filter|array_merge|array_keys|array_values|in_array|is_array|is_string|is_int|is_bool|is_null|json_encode|json_decode|var_dump|print_r|sprintf|explode|implode|substr|strpos|str_replace|preg_match|file_get_contents|file_put_contents)$/i,operator=/^(?:\?->|->|::|=>|===|!==|==|!=|<=|>=|\?\?|\+\+|--|[+*/%!=<>.&|^~-]+)$/;const color=lower.startsWith('<?')||lower==='?>'?palette.meta:lower.startsWith('//')||lower.startsWith('#')||lower.startsWith('/*')?palette.comment:value[0]==='\''||value[0]==='"'?palette.string:value[0]==='$'?palette.variable:typeWords.test(value)?palette.type:builtinFunctions.test(value)?palette.builtIn:operator.test(value)?palette.operator:/^\d/.test(value)?palette.number:/^[{}()[\];,.?:]$/.test(value)?palette.punctuation:/^[A-Za-z_]/.test(value)?palette.function:palette.keyword;for(let index=token.index;index<token.index+value.length;index++)colors[index]=color}
      return colors
    }
    const markup=hljs.highlight(source,{language,ignoreIllegals:true}).value,colors:Array<string|undefined>=Array(source.length),stack:Array<string|undefined>=[];let offset=0,match:RegExpExecArray|null;const tokens=/<span class="([^"]*)">|<\/span>|&(?:amp|lt|gt|quot|#x27|#39);|[^<>&]+|./gs
    while((match=tokens.exec(markup))){const token=match[0];if(token.startsWith('<span')){stack.push(tokenColor(match[1],dark,language)||stack[stack.length-1]);continue}if(token==='</span>'){stack.pop();continue}const text=token[0]==='&'?token.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#(?:x27|39);/g,"'"):token;for(const character of text){if(offset<colors.length)colors[offset]=character==='\n'?undefined:stack[stack.length-1];offset+=character.length}}
    return colors
  }catch{return undefined}
}
