import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { HelpView } from './helpView'
import { PresentationView } from './presentationView'
import { setLanguage } from './i18n'
import './styles.css'

// Das Präsentationsfenster teilt sich Build und Session mit dem Editor, bekommt aber eine eigene Oberfläche ohne Anmeldung.
const isPresentationWindow = /(?:^|\/)present$/.test(window.location.pathname.replace(/\/+$/, ''))
// Die Anwendungshilfe ist eine eigene Browserseite ohne Anmeldung. Sie ist auf Deutsch, wie ihre Texte.
const isHelpWindow = window.location.pathname.replace(/\/+$/, '') === '/help'
if (isHelpWindow) setLanguage('de')

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{isPresentationWindow ? <PresentationView /> : isHelpWindow ? <HelpView /> : <App />}</React.StrictMode>,
)
