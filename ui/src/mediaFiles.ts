// Dateiarten des Multimedia-Archivs: Bilder, Videos, Audios und PDFs. Die Endungen müssen zur Liste in server/server.py passen (ASSET_TYPES).
// Ein Eintrag "![Titel](Datei)" wird nach der Endung zum Bild, Video oder Audio; Video und Audio spielt der Editor und der Lesemodus ab.

export type MediaKind = 'image' | 'video' | 'audio' | 'document'

const KIND_BY_EXTENSION: Record<string, MediaKind> = {
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image',
  mp4: 'video', m4v: 'video', webm: 'video', mov: 'video',
  mp3: 'audio', m4a: 'audio', ogg: 'audio', oga: 'audio', wav: 'audio', flac: 'audio',
  pdf: 'document',
}

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac',
  pdf: 'application/pdf',
}

// Obergrenzen wie im Server (IMAGE_UPLOAD_LIMIT, MEDIA_UPLOAD_LIMIT).
export const IMAGE_UPLOAD_LIMIT = 12 * 1024 * 1024
export const MEDIA_UPLOAD_LIMIT = 200 * 1024 * 1024

// Auswahlliste für Dateidialoge.
export const MEDIA_ACCEPT = Object.keys(KIND_BY_EXTENSION).map(extension => `.${extension}`).join(',')
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp'

// Kleingeschriebene Endung ohne Abfrageteile ("?x=1" bzw. "#t=3" gehören nicht dazu).
export function extensionOf(path: string): string {
  return (path.split(/[?#]/)[0].match(/\.([^./\\]+)$/)?.[1] ?? '').toLowerCase()
}

// Art der Datei nach der Endung; null, wenn das Archiv sie nicht annimmt.
export function mediaKindOf(path: string): MediaKind | null {
  return KIND_BY_EXTENSION[extensionOf(path)] ?? null
}

// MIME-Typ nach der Endung. Der Browser meldet ihn für Audio uneinheitlich (z. B. "audio/x-m4a"), daher gilt die Endung.
export function mediaMimeOf(path: string): string {
  return MIME_BY_EXTENSION[extensionOf(path)] ?? ''
}

// Endung eines Dateinamens vom Datenträger. Anders als extensionOf bleiben "#" und "?" Teil des Namens ("Urlaub #1.mp4").
function fileNameExtensionOf(name: string): string {
  return (name.match(/\.([^./\\]+)$/)?.[1] ?? '').toLowerCase()
}

// Art und MIME-Typ eines Dateinamens (Upload, Drag & Drop, Zwischenablage).
export function mediaKindOfFile(name: string): MediaKind | null {
  return KIND_BY_EXTENSION[fileNameExtensionOf(name)] ?? null
}

export function mediaMimeOfFile(name: string): string {
  return MIME_BY_EXTENSION[fileNameExtensionOf(name)] ?? ''
}

export function isInsertableMedia(file: File): boolean {
  return mediaKindOfFile(file.name) !== null
}

export function uploadLimitOf(kind: MediaKind): number {
  return kind === 'image' ? IMAGE_UPLOAD_LIMIT : MEDIA_UPLOAD_LIMIT
}

// Art eines Eintrags aus dem Archiv: der Server liefert den MIME-Typ, daraus folgt die Art.
export function mediaKindOfMime(mime: string): MediaKind {
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf') return 'document'
  return 'image'
}

// Namensfilter des Archiv-Dialogs: Teilstring ohne Groß- und Kleinschreibung; leere Suche trifft alles.
export function mediaNameMatches(name: string, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return !needle || name.toLocaleLowerCase().includes(needle)
}

// Arten mit eigenem Player (Video, Audio, PDF); Bilder laufen über den Bild-Cache des Canvas.
export function playableKindOf(path: string): 'video' | 'audio' | 'document' | null {
  const kind = mediaKindOf(path)
  return kind === 'video' || kind === 'audio' || kind === 'document' ? kind : null
}

// Ziehen am Griff: PDFs dürfen in Breite und Höhe unabhängig voneinander geändert werden (free).
// Bilder und Videos behalten ihr Seitenverhältnis, die Höhe folgt also der Breite.
export function dragResizedFrame(free: boolean, start: { width: number; height: number }, delta: { dx: number; dy: number }): { width: number; height: number } {
  const width = Math.max(32, start.width + delta.dx)
  if (free) return { width, height: Math.max(32, start.height + delta.dy) }
  return { width, height: width * start.height / start.width }
}
