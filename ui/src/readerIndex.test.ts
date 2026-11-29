import {describe, expect, it} from 'vitest'
import {allRootPages, expandIndexBlocks, filterIndexItems, hasParallelFiles, indexExportMarkdown, indexTreeItems, readerSections, restoreIndexBlocks, rootPagesIn, sectionOf, type IndexRow, type ReaderTreeItem} from './readerIndex'
import {indexMarkParts} from './markdownMarkers'

const note=(path:string,tags:string[]=[],title?:string):ReaderTreeItem=>({type:'note',name:path.split('/').pop()!.replace(/\.md$/,''),path,title,tags})
const folder=(path:string,children:ReaderTreeItem[],title?:string):ReaderTreeItem=>({type:'folder',name:path.split('/').pop()!,path,title,children})

const tree:ReaderTreeItem[]=[
  folder('Alpha',[
    note('Alpha/Start.md',['root'],'Alpha Start'),
    folder('Alpha/Sub',[note('Alpha/Sub/Tief.md',['Root'],'Tief'),note('Alpha/Sub/Plain.md',['Tag1'],'Plain')],'Unterordner'),
    note('Alpha/Kapitel.md',['Tag1'],'Kapitel'),
  ],'Alpha-Titel'),
  folder('Leer',[note('Leer/Notiz.md',['Tag9'],'Notiz')]),
  folder('Ohne',[]),
  folder('Beta',[note('Beta/Zweite.md',['tag2'],'Zweite')]),
  note('Wurzel.md',['root'],'Wurzel'),
]

const options={title:'Inhalt',emptyText:'Keine passenden Seiten.',isOpen:()=>false}
const shape=(rows:IndexRow[])=>rows.map(row=>row.kind==='empty'?[row.kind,row.label]:[row.kind,row.label,row.depth,...(row.kind==='folder'?[row.open]:[])])

describe('indexMarkParts', () => {
  it('reads the marker only as a whole line', () => {
    expect(indexMarkParts('[!index]')).toEqual({title:'',tags:[]})
    expect(indexMarkParts('  [!index:Tag1, tag2 ]  ')).toEqual({title:'',tags:['tag1','tag2']})
    expect(indexMarkParts('[!index:]')).toEqual({title:'',tags:[]})
    expect(indexMarkParts('Text [!index]')).toBeNull()
    expect(indexMarkParts('[!indexer]')).toBeNull()
  })

  it('reads the title in parentheses before the tags', () => {
    expect(indexMarkParts('[!index(Titel):]')).toEqual({title:'Titel',tags:[]})
    expect(indexMarkParts('[!index(Mein Inhalt):Tag1]')).toEqual({title:'Mein Inhalt',tags:['tag1']})
    expect(indexMarkParts('[!index(Nur Titel)]')).toEqual({title:'Nur Titel',tags:[]})
    expect(indexMarkParts('[!index()]')).toEqual({title:'',tags:[]})
    expect(indexMarkParts('[!index(Offen]')).toBeNull()
  })
})

describe('reader sections and start pages', () => {
  it('lists only first-level folders that contain a root page', () => {
    expect(readerSections(tree).map(item => item.path)).toEqual(['Alpha'])
  })

  it('gives a section all root pages below it, but the start page only top-level ones', () => {
    expect(rootPagesIn(tree,'Alpha').map(item => item.path)).toEqual(['Alpha/Start.md','Alpha/Sub/Tief.md'])
    expect(rootPagesIn(tree,'').map(item => item.path)).toEqual(['Wurzel.md'])
    expect(allRootPages(tree).map(item => item.path)).toEqual(['Alpha/Start.md','Alpha/Sub/Tief.md','Wurzel.md'])
  })

  it('takes the section from the first path segment', () => {
    expect(sectionOf('Alpha/Sub/Tief.md')).toBe('Alpha')
    expect(sectionOf('Wurzel.md')).toBe('')
  })
})

describe('filterIndexItems', () => {
  it('keeps all pages without tags and drops folders without pages', () => {
    expect(filterIndexItems(tree,[]).map(item => item.path)).toEqual(['Alpha','Leer','Beta','Wurzel.md'])
  })

  it('matches tags case-insensitively and keeps pages with any of the listed tags', () => {
    const kept=filterIndexItems(tree,['tag1','tag2'])
    expect(kept.map(item => item.path)).toEqual(['Alpha','Beta'])
    const alpha=kept[0]
    expect(alpha.children?.map(item => item.path)).toEqual(['Alpha/Sub','Alpha/Kapitel.md'])
    expect(alpha.children?.[0].children?.map(item => item.path)).toEqual(['Alpha/Sub/Plain.md'])
  })
})

describe('expandIndexBlocks', () => {
  it('replaces the marker by an open callout with one line per entry, folders collapsed by default', () => {
    const source='Einleitung\n[!index:tag1,tag9]\nEnde'
    const {content,blocks}=expandIndexBlocks(source,tree,options)
    const lines=content.split('\n')
    expect(lines[0]).toBe('Einleitung')
    expect(lines[1]).toBe('> [!info] Inhalt')
    expect(lines[2]).toBe('>')
    expect(lines[3]).toBe('>')
    expect(lines[4]).toBe('>')
    expect(lines[5]).toBe('>')
    expect(lines[6]).toBe('Ende')
    expect(blocks).toHaveLength(1)
    expect(blocks[0].rowCount).toBe(2)
    expect(blocks[0].bodyLines).toBe(4)
    expect(shape(blocks[0].rows)).toEqual([['folder','Alpha-Titel',0,false],['folder','Leer',0,false]])
    // Der Eintrag beginnt nach der freien Zeile oben: Einträge plus freie Zeile unten, dann der Text.
    expect(content.slice(blocks[0].bodyOffset).startsWith('>\n>\n>\nEnde')).toBe(true)
    expect(restoreIndexBlocks(content,blocks)).toBe(source)
  })

  it('uses the title from the marker as callout title', () => {
    const {content,blocks}=expandIndexBlocks('[!index(Kapitel-Übersicht):tag1]',tree,options)
    expect(content.split('\n')[0]).toBe('> [!info] Kapitel-Übersicht')
    expect(blocks[0].marker).toBe('[!index(Kapitel-Übersicht):tag1]')
  })

  it('falls back to the default title without a title in the marker', () => {
    const {content}=expandIndexBlocks('[!index(  ):]',tree,options)
    expect(content.split('\n')[0]).toBe('> [!info] Inhalt')
  })

  it('shows the children of opened folders indented, in tree order', () => {
    const isOpen=(_ordinal:number,path:string)=>path==='Alpha'||path==='Alpha/Sub'
    const {blocks}=expandIndexBlocks('[!index:tag1,tag2]',tree,{...options,isOpen})
    expect(shape(blocks[0].rows)).toEqual([
      ['folder','Alpha-Titel',0,true],
      ['folder','Unterordner',1,true],
      ['note','Plain',2],
      ['note','Kapitel',1],
      ['folder','Beta',0,false],
    ])
    expect(blocks[0].rowCount).toBe(5)
  })

  it('opens folders per marker ordinal', () => {
    const isOpen=(ordinal:number,path:string)=>ordinal===1&&path==='Alpha'
    const {blocks}=expandIndexBlocks('[!index]\n\n[!index]',tree,{...options,isOpen})
    expect(blocks.map(block => block.rowCount)).toEqual([4,7])
    expect(shape(blocks[0].rows)[0]).toEqual(['folder','Alpha-Titel',0,false])
    expect(shape(blocks[1].rows)[0]).toEqual(['folder','Alpha-Titel',0,true])
  })

  it('shows a single empty line when no page matches', () => {
    const {blocks}=expandIndexBlocks('[!index:nichts]',tree,options)
    expect(blocks[0].rows).toEqual([{kind:'empty',label:'Keine passenden Seiten.'}])
    expect(blocks[0].rowCount).toBe(1)
  })

  it('leaves markers inside code blocks alone', () => {
    const {content,blocks}=expandIndexBlocks('```\n[!index]\n```\n[!index:tag2]',tree,options)
    expect(content.split('\n')[1]).toBe('[!index]')
    expect(blocks).toHaveLength(1)
    expect(blocks[0].ordinal).toBe(0)
  })

  it('restores the source after a display-only change of the same length', () => {
    const source='Vorher\n[!index]\n\n- [ ] Aufgabe\nNachher'
    const {content,blocks}=expandIndexBlocks(source,tree,options)
    const toggled=content.replace('- [ ] Aufgabe','- [x] Aufgabe')
    expect(restoreIndexBlocks(toggled,blocks)).toBe(source.replace('- [ ] Aufgabe','- [x] Aufgabe'))
    expect(restoreIndexBlocks(content,blocks)).toBe(source)
  })
})

describe('index tree folders', () => {
  it('detects parallel directories with notes, including notes in subdirectories', () => {
    expect(hasParallelFiles(tree)).toBe(true)
    expect(hasParallelFiles([folder('A',[note('A/x.md')]),folder('B',[folder('B/C',[note('B/C/y.md')])])])).toBe(true)
    expect(hasParallelFiles([folder('A',[folder('A/B',[note('A/B/x.md')])]),note('r.md')])).toBe(false)
  })

  it('shows only the notes when no parallel directories contain notes', () => {
    const single=[folder('Projekt',[folder('Projekt/Teil',[note('Projekt/Teil/a.md',[],'A')]),note('Projekt/b.md',[],'B')])]
    expect(indexTreeItems(single).map(item => item.path)).toEqual(['Projekt/Teil/a.md','Projekt/b.md'])
    expect(indexTreeItems(single).every(item => item.type === 'note')).toBe(true)
  })

  it('hides the main directory but keeps the folders once parallel directories contain notes', () => {
    const main=[folder('Haupt',[folder('Haupt/A',[note('Haupt/A/x.md')]),folder('Haupt/B',[note('Haupt/B/y.md')])],'Haupt')]
    expect(indexTreeItems(main).map(item => item.path)).toEqual(['Haupt/A','Haupt/B'])
  })

  it('renders no folder row for a single-directory vault without parallels', () => {
    const {blocks}=expandIndexBlocks('[!index]',[folder('Solo',[note('Solo/a.md',[],'A')])],options)
    expect(shape(blocks[0].rows)).toEqual([['note','A',0]])
  })
})

describe('index block with prefix marks and the templates folder', () => {
  it('recognizes the marker after alignment and color marks', () => {
    expect(indexMarkParts('[!a:center] [!index]')).toEqual({title:'',tags:[]})
    expect(indexMarkParts('[!C:red:blue] [!a] [!index(Titel):Tag1]')).toEqual({title:'Titel',tags:['tag1']})
    expect(indexMarkParts('[!a:center][!index]')).toBeNull()
    expect(indexMarkParts('[!a:center] Text [!index]')).toBeNull()
    expect(indexMarkParts('[!foo] [!index]')).toBeNull()
  })

  it('never lists the templates folder in an index block', () => {
    const withTemplates:ReaderTreeItem[]=[...tree,folder('Vorlagen',[note('Vorlagen/Brief.md',['root'],'Brief')],'Vorlagen')]
    const {blocks}=expandIndexBlocks('[!index]\n[!index:root]',withTemplates,options)
    const labels=blocks.map(block=>shape(block.rows))
    expect(JSON.stringify(labels)).not.toContain('Brief')
    expect(JSON.stringify(labels)).not.toContain('Vorlagen')
  })
})

describe('index export as markdown list', () => {
  const exportTree:ReaderTreeItem[]=[
    folder('Alpha',[note('Alpha/Start.md',['root'],'Alpha Start'),folder('Alpha/Sub',[note('Alpha/Sub/Tief.md',[],'Tief')],'Unterordner')],'Alpha-Titel'),
    folder('Vorlagen',[note('Vorlagen/Brief.md',[],'Brief')],'Vorlagen'),
  ]
  const exportOptions={title:'Inhalt',emptyText:'Keine passenden Seiten.',href:()=>null}

  it('writes plain text without links when no href is given', () => {
    const md=indexExportMarkdown('[!index]',exportTree,exportOptions)
    // Ein einziger Ordner mit Notizen zeigt nur die Notizen, wie im Lesemodus.
    expect(md).toBe('> [!info] Inhalt\n> - Alpha Start\n> - Tief')
  })

  it('keeps folder rows when several folders hold notes', () => {
    const parallel:ReaderTreeItem[]=[folder('Alpha',[note('Alpha/Start.md',[],'Start')],'Alpha'),folder('Beta',[note('Beta/Zweite.md',[],'Zweite')],'Beta')]
    expect(indexExportMarkdown('[!index]',parallel,exportOptions)).toBe('> [!info] Inhalt\n> - **Alpha**\n>   - Start\n> - **Beta**\n>   - Zweite')
  })

  it('links notes through href and keeps folders as plain rows', () => {
    const md=indexExportMarkdown('[!index]',exportTree,{...exportOptions,href:path=>`../${encodeURIComponent(path)}`})
    expect(md).toContain('- [Alpha Start](../Alpha%2FStart.md)')
    expect(md).toContain('- [Tief](../Alpha%2FSub%2FTief.md)')
    expect(md).not.toContain('Vorlagen')
  })

  it('leaves code blocks and other lines untouched and never lists the templates folder', () => {
    const md=indexExportMarkdown('```\n[!index]\n```\n[!index(Titel):root]',exportTree,exportOptions)
    expect(md.startsWith('```\n[!index]\n```\n> [!info] Titel')).toBe(true)
    expect(md).not.toContain('Brief')
    expect(md).not.toContain('Tief')
  })

  it('escapes markdown characters in labels', () => {
    const md=indexExportMarkdown('[!index]',[note('Notiz [1]*.md',[],'Notiz [1]*')],exportOptions)
    expect(md).toContain('- Notiz \\[1\\]\\*')
  })
})
