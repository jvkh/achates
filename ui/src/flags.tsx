import type { Language } from './i18n'

// Flags are drawn inline because the icon set has no flag glyphs.
export function LanguageFlag({ code, className = 'language-flag' }: { code: Language; className?: string }) {
  return <svg className={className} viewBox="0 0 60 30" aria-hidden="true" focusable="false">
    {code === 'de' ? <>
      <rect width="60" height="10" fill="#000000"/>
      <rect y="10" width="60" height="10" fill="#DD0000"/>
      <rect y="20" width="60" height="10" fill="#FFCE00"/>
    </> : <>
      <clipPath id="language-flag-gb-clip"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z"/></clipPath>
      <rect width="60" height="30" fill="#012169"/>
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#FFFFFF" strokeWidth="6"/>
      <path d="M0,0 L60,30 M60,0 L0,30" clipPath="url(#language-flag-gb-clip)" stroke="#C8102E" strokeWidth="4"/>
      <path d="M30,0 v30 M0,15 h60" stroke="#FFFFFF" strokeWidth="10"/>
      <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6"/>
    </>}
  </svg>
}
