// Hilfetexte zu Fehlermeldungen. Die Regeln prüfen sowohl den deutschen Originaltext
// als auch die englische Übersetzung, weil die Meldung bereits übersetzt ankommt.
// Die Rückgabe sind deutsche Schlüssel, die die Anzeige mit t() übersetzt.

type HintRule = { pattern: RegExp; hints: string[] }

const RULES: HintRule[] = [
  {
    pattern: /Pop-?ups|Präsentationsfenster|presentation window/i,
    hints: [
      'Erlaube Pop-ups für diese Seite in den Einstellungen deines Browsers.',
      'Starte die Präsentation danach erneut.',
    ],
  },
  {
    pattern: /Zwischenablage|clipboard/i,
    hints: [
      'Füge den Text mit ⌘V bzw. Strg+V direkt ein.',
      'Erlaube dem Browser den Zugriff auf die Zwischenablage, wenn du das Einfügen über das Menü nutzen willst.',
    ],
  },
  {
    pattern: /Vollbild|fullscreen/i,
    hints: [
      'Versuche es erneut per Klick; manche Browser erlauben Vollbild nur nach einer direkten Aktion.',
      'Alternativ kannst du die Vollbildfunktion des Browsers nutzen (z. B. F11).',
    ],
  },
  {
    pattern: /Lege zuerst ein Archiv an|Create an archive first/i,
    hints: ['Erstelle zuerst ein Archiv und wähle es aus, bevor du Notizen oder Ordner anlegst.'],
  },
  {
    pattern: /Schrägstrich|slash|gültigen Namen|valid name/i,
    hints: [
      'Verwende im Namen keine Schrägstriche (/ oder \\).',
      'Leere Namen sowie „.“ und „..“ sind nicht erlaubt.',
    ],
  },
  {
    pattern: /selbst|itself|Unterordner|subfolder/i,
    hints: ['Wähle ein Ziel, das nicht im betroffenen Element selbst liegt.'],
  },
  {
    pattern: /Überschrift|heading/i,
    hints: [
      'Prüfe die Schreibweise der Überschrift im Link.',
      'Stelle sicher, dass die Überschrift im Zieldokument tatsächlich vorkommt.',
    ],
  },
  {
    pattern: /Keine Notiz|No note/i,
    hints: ['Prüfe den Namen im Link oder lege die Notiz zuerst an.'],
  },
  {
    pattern: /Speicher|Saving|Save/i,
    hints: [
      'Dein Text steht noch im Editor. Kopiere ihn sicherheitshalber, bevor du etwas änderst.',
      'Prüfe die Verbindung zum Server und versuche es erneut.',
    ],
  },
  {
    pattern: /Medien-Objekt|Bild|image/i,
    hints: ['Prüfe, ob die Datei ein unterstütztes Medien-Objekt-Format hat und nicht zu groß ist.'],
  },
  {
    pattern: /Anmeldung|Login|Serverantwort|server|Server|fetch|Netzwerk|network|HTTP/i,
    hints: [
      'Prüfe die Verbindung zum Server.',
      'Melde dich bei Bedarf erneut an.',
    ],
  },
  {
    pattern: /Export|Download/i,
    hints: ['Prüfe, ob der Browser Downloads erlaubt, und versuche den Vorgang erneut.'],
  },
]

const FALLBACK_HINTS = [
  'Versuche die Aktion erneut.',
  'Wenn der Fehler bleibt, lade die Seite neu. Kopiere vorher ungespeicherte Änderungen.',
]

const MAX_HINTS = 3

export function errorHints(message: string): string[] {
  const hints: string[] = []
  for (const rule of RULES) {
    if (!rule.pattern.test(message)) continue
    for (const hint of rule.hints) if (!hints.includes(hint)) hints.push(hint)
  }
  if (!hints.length) return FALLBACK_HINTS
  return hints.slice(0, MAX_HINTS)
}
