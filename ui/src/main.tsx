import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { PresentationView } from './presentationView'
import './styles.css'

// Das Präsentationsfenster teilt sich Build und Session mit dem Editor, bekommt aber eine eigene Oberfläche ohne Anmeldung.
const isPresentationWindow = /(?:^|\/)present$/.test(window.location.pathname.replace(/\/+$/, ''))

createRoot(document.getElementById('root')!).render(<React.StrictMode>{isPresentationWindow ? <PresentationView /> : <App />}</React.StrictMode>)
