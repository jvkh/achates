import {describe,expect,it} from 'vitest'
import {archiveInfoFileBase,archiveInfoPath} from './archiveInfo'

describe('Infodatei eines Archivs', () => {
  it('nutzt „Info“, wenn kein Name eingegeben ist', () => {
    expect(archiveInfoFileBase('')).toBe('Info')
    expect(archiveInfoFileBase('   ')).toBe('Info')
    expect(archiveInfoPath('Reisen','')).toBe('Reisen/Info.md')
  })

  it('entfernt die Endung .md und ersetzt Schrägstriche', () => {
    expect(archiveInfoFileBase('Lies mich.md')).toBe('Lies mich')
    expect(archiveInfoPath('Reisen','Lies/mich')).toBe('Reisen/Lies-mich.md')
  })
})
