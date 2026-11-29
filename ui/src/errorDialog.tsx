import { CircleAlert } from 'lucide-react'
import { errorHints } from './errorHints'
import { t } from './i18n'

export function ErrorDialog({message,onClose}:{message:string;onClose:()=>void}) {
  const hints=errorHints(message)
  return <div className="options-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}>
    <div className="metadata-dialog error-dialog" role="alertdialog" aria-modal="true" aria-labelledby="error-dialog-title" aria-describedby="error-dialog-message">
      <header className="metadata-dialog-header error-dialog-header">
        <CircleAlert size={20} className="error-dialog-icon" aria-hidden="true"/>
        <div><h2 id="error-dialog-title">{t('Es ist ein Fehler aufgetreten')}</h2></div>
      </header>
      <p id="error-dialog-message" className="error-dialog-message">{message}</p>
      <div className="error-dialog-hints">
        <strong>{t('So kannst du den Fehler beheben:')}</strong>
        <ul>{hints.map(hint=><li key={hint}>{t(hint)}</li>)}</ul>
      </div>
      <footer className="metadata-dialog-actions">
        <button type="button" autoFocus data-dialog-cancel onClick={onClose}>{t('OK')}</button>
      </footer>
    </div>
  </div>
}
