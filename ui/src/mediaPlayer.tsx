import { useRef, useState } from 'react'
import { ExternalLink, Maximize, Pause, Play, Scaling, Volume2, VolumeX } from 'lucide-react'
import { t } from './i18n'

// Video und Audio im Editor und im Lesemodus. Der Canvas reserviert den Platz, der Player liegt als Overlay darüber.
// Audio zeigt die Player-Elemente des Browsers anstelle einer Grafik. Video hat seine Steuerleiste unterhalb des Bildes.

export type PlayableKind = 'video' | 'audio' | 'document'

// Ein abspielbarer Eintrag im Layout. top und left liegen in Inhaltskoordinaten, wie die Overlays der Blöcke.
// editing: der Link der Zeile wird gerade bearbeitet; der Player bleibt sichtbar, ist aber abgeschwächt.
export type MediaBox = { key: string; kind: PlayableKind; src: string; left: number; top: number; width: number; height: number; editing?: boolean }

export const MEDIA_VIDEO_WIDTH = 560
export const MEDIA_VIDEO_MAX_HEIGHT = 360
export const MEDIA_VIDEO_CONTROLS_HEIGHT = 44
// Seitenverhältnis (Höhe je Breite), solange die Abmessungen des Videos noch nicht bekannt sind.
export const MEDIA_DEFAULT_ASPECT = 9 / 16
export const MEDIA_AUDIO_WIDTH = 420
export const MEDIA_AUDIO_HEIGHT = 56
// PDF: Seitenverhältnis einer A4-Seite und Obergrenze der Anzeigehöhe (Seiten brauchen mehr Höhe als Videos).
export const MEDIA_DOCUMENT_ASPECT = 1.414
export const MEDIA_DOCUMENT_MAX_HEIGHT = 720

// Größe des Players in der Zeile. Ein Maß im Text ("|480" bzw. "|480x270") setzt die Breite und bei Video die Bildhöhe.
// Ohne Höhenmaß folgt das Video bzw. PDF seinem Seitenverhältnis (aspect), höchstens MEDIA_VIDEO_MAX_HEIGHT bzw. MEDIA_DOCUMENT_MAX_HEIGHT hoch.
export function mediaBoxSize(kind: PlayableKind, target: { width?: number | null; height?: number | null } | null, maxWidth: number, aspect = MEDIA_DEFAULT_ASPECT): { width: number; height: number } {
  if (kind === 'audio') return { width: Math.min(maxWidth, target?.width || MEDIA_AUDIO_WIDTH), height: MEDIA_AUDIO_HEIGHT }
  const width = Math.min(maxWidth, target?.width || MEDIA_VIDEO_WIDTH)
  const frame = target?.height || Math.min(Math.round(width * aspect), kind === 'document' ? MEDIA_DOCUMENT_MAX_HEIGHT : MEDIA_VIDEO_MAX_HEIGHT)
  return { width, height: frame + MEDIA_VIDEO_CONTROLS_HEIGHT }
}

export function sameMediaBoxes(left: MediaBox[], right: MediaBox[]): boolean {
  return left.length === right.length && left.every((box, index) => {
    const other = right[index]
    return box.key === other.key && box.kind === other.kind && box.src === other.src && box.left === other.left && box.top === other.top && box.width === other.width && box.height === other.height && Boolean(box.editing) === Boolean(other.editing)
  })
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const minutes = Math.floor(total / 60)
  const rest = String(total % 60).padStart(2, '0')
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

// Beschriftung für Steuerleiste und Bedienhilfen: die Medienart (bei PDFs bewusst ohne Dateinamen).
export function mediaLabelOf(box: MediaBox): string {
  if (box.kind === 'audio') return t('Audio abspielen')
  if (box.kind === 'document') return t('PDF')
  return t('Video abspielen')
}

// onSelect: der Canvas wählt das Video dann wie ein Bild (Rahmen, Ziehpunkt, Ausrichtung, Maße). Der Player liegt über dem Canvas und fängt Klicks ab, daher kommt die Auswahl über den Knopf im Steuerbalken.
export function MediaPlayer({ box, label, onSelect, selected = false }: { box: MediaBox; label: string; onSelect?: () => void; selected?: boolean }) {
  return <div className={`media-overlay media-overlay-${box.kind}${box.editing ? ' media-overlay-editing' : ''}`} style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    onMouseDown={event => event.stopPropagation()}>
    {box.kind === 'audio'
      ? <audio className="media-audio" controls preload="metadata" src={box.src} aria-label={label}/>
      : box.kind === 'document'
        ? <DocumentPlayer src={box.src} label={label} frameHeight={box.height - MEDIA_VIDEO_CONTROLS_HEIGHT} onSelect={onSelect} selected={selected}/>
        : <VideoPlayer src={box.src} label={label} frameHeight={box.height - MEDIA_VIDEO_CONTROLS_HEIGHT} onSelect={onSelect}/>}
  </div>
}

// PDF im Browser-Viewer (iframe). Die Steuerleiste zeigt den Namen, Vollbild und die Größenauswahl; die Seiten blättert der Viewer selbst.
// Solange das PDF nicht ausgewählt ist, legt sich eine transparente Fläche über den iframe: ein Klick wählt es aus wie ein Bild (Ziehpunkt an der Ecke). Danach ist der Viewer bedienbar.
function DocumentPlayer({ src, label, frameHeight, onSelect, selected }: { src: string; label: string; frameHeight: number; onSelect?: () => void; selected: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  return <figure className="media-video media-document" style={{ position: 'relative' }}>
    <iframe ref={frame} src={src} title={label} className="media-document-frame" style={{ height: frameHeight }}/>
    {onSelect && !selected && <div className="media-document-shield" title={label} style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: frameHeight, cursor: 'pointer' }}
      onPointerDown={event => { event.preventDefault(); onSelect() }}/>}
    <div className="media-bar">
      <span className="media-document-name" aria-hidden="true"/>
      {onSelect && <button type="button" className="media-button" aria-label={t('Größe und Ausrichtung')} title={t('Größe und Ausrichtung')} onClick={onSelect}><Scaling size={15}/></button>}
      <button type="button" className="media-button" aria-label={t('PDF in neuem Tab öffnen')} title={t('PDF in neuem Tab öffnen')} onClick={() => window.open(src, '_blank', 'noopener')}><ExternalLink size={15}/></button>
      <button type="button" className="media-button" aria-label={t('Vollbild')} onClick={() => void frame.current?.requestFullscreen?.().catch(() => {})}><Maximize size={15}/></button>
    </div>
  </figure>
}

function VideoPlayer({ src, label, frameHeight, onSelect }: { src: string; label: string; frameHeight: number; onSelect?: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [muted, setMuted] = useState(false)

  const toggle = () => {
    const element = video.current
    if (!element) return
    if (element.paused) void element.play().catch(() => setPlaying(false))
    else element.pause()
  }
  const seek = (value: number) => {
    if (video.current) video.current.currentTime = value
    setTime(value)
  }
  const toggleMute = () => {
    const element = video.current
    if (!element) return
    element.muted = !element.muted
    setMuted(element.muted)
  }
  const fullscreen = () => {
    void video.current?.requestFullscreen?.().catch(() => {})
  }

  return <figure className="media-video">
    <video ref={video} src={src} preload="metadata" playsInline aria-label={label} className="media-video-frame" style={{ height: frameHeight }}
      onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
      onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
      onDurationChange={event => setDuration(event.currentTarget.duration)}/>
    <div className="media-bar">
      <button type="button" className="media-button" aria-label={playing ? t('Pause') : t('Abspielen')} onClick={toggle}>{playing ? <Pause size={15}/> : <Play size={15}/>}</button>
      <input type="range" className="media-seek" min={0} max={Number.isFinite(duration) ? duration : 0} step="any" value={Math.min(time, Number.isFinite(duration) ? duration : 0)}
        aria-label={t('Position')} onChange={event => seek(Number(event.target.value))}/>
      <span className="media-time">{formatTime(time)} / {formatTime(duration)}</span>
      <button type="button" className="media-button" aria-label={muted ? t('Ton einschalten') : t('Stumm schalten')} onClick={toggleMute}>{muted ? <VolumeX size={15}/> : <Volume2 size={15}/>}</button>
      {onSelect && <button type="button" className="media-button" aria-label={t('Größe und Ausrichtung')} title={t('Größe und Ausrichtung')} onClick={onSelect}><Scaling size={15}/></button>}
      <button type="button" className="media-button" aria-label={t('Vollbild')} onClick={fullscreen}><Maximize size={15}/></button>
    </div>
  </figure>
}
