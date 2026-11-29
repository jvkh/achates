import app from './app'
import common from './common'
import dialogs from './dialogs'
import editor from './editor'
import export_ from './export'
import markdown from './markdown'
import server from './server'

// Merged English dictionary: German source text -> English text.
const english: Record<string, string> = {
  ...common,
  ...app,
  ...editor,
  ...dialogs,
  ...export_,
  ...markdown,
  ...server,
}

export default english
