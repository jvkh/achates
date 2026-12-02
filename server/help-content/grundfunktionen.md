[!a:center] # Grundfunktionen

## Notiz anlegen und öffnen

- **Neue Datei** im Dateibaum legt eine Notiz an (siehe [Dateibaum](dateibaum.md)).
- Mehrere Notizen sind gleichzeitig geöffnet. Jede hat einen **Reiter** oberhalb des Editors.
- Ein Reiter schließt sich über sein Schließen-Symbol.
- Das Menü **Geöffnete Dateien** schließt alle Dateien oder stellt die Reiter zurück.

## Speichern

Änderungen werden automatisch gespeichert. Etwa 650 Millisekunden nach der letzten Änderung schreibt die Anwendung die Notiz. Die Anzeige zeigt „Speichert …“ während des Speicherns und „Speicherfehler“, wenn es nicht klappt.

Wer die Seite verlässt, obwohl Änderungen noch nicht gespeichert sind, bekommt eine Rückfrage des Browsers.

## Schnellwechsel

**Strg+O** (⌘+O auf dem Mac) öffnet den Schnellwechsel. Man tippt einen Teil des Titels oder des Ordnernamens, dann öffnet Enter die Notiz.

## Suche in der Notiz

- **Strg+F** (⌘+F) öffnet die Suche im Dokument. Zwei Optionen: **Groß-/Kleinschreibung berücksichtigen** und **Nur ganze Wörter suchen**. Enter springt zum nächsten Treffer, Umschalt+Enter zum vorherigen, Esc schließt die Suche.
- **Strg+H** (⌘+H) öffnet Suchen und Ersetzen. Die Knöpfe **Ersetzen** und **Alle ersetzen** wirken auf die Treffer. Mit **Ersetzen einblenden** und **Ersetzen ausblenden** zeigt man das Feld oder blendet es aus.

## Rückgängig und Wiederholen

**Strg+Z** (⌘+Z) nimmt die letzte Änderung zurück, **Strg+Umschalt+Z** stellt sie wieder her.

## Metadaten

Im Menü **Weitere Funktionen** öffnet **Metadaten** den Dialog zur Notiz:

- **Dateiname** (mit „.md“), **Titel im Verzeichnisbaum**, **Symbol**.
- **Status**: Entwurf, Überarbeitung, Freigegeben, Veraltet oder kein Status.
- **Kurzbeschreibung** und **Tags**. Mehrere Tags werden durch Kommas getrennt. Vorgeschlagen werden Tags, die im Archiv schon vorkommen.
- **Erstellt** und **Geändert** zeigt der Dialog nur an.

## Gliederung und Backlinks

- **Gliederung** im Menü **Weitere Funktionen** listet die Überschriften der Notiz. Ein Klick springt zur Stelle. Eine Notiz ohne Überschriften zeigt einen entsprechenden Hinweis.
- **Backlinks** zeigt alle Notizen, die auf die aktuelle Notiz verlinken. Gefunden werden Markdown-Links und Wiki-Links „[[…]]“. Gibt es keine, steht das im Dialog.

## Papierkorb

Gelöschte Notizen und Ordner landen im Papierkorb. Ihn öffnet man im Menü des Dateibaums. Dort lassen sich Einträge wiederherstellen oder endgültig löschen. **Papierkorb leeren** entfernt alle Einträge endgültig, das lässt sich nicht rückgängig machen.

## Multimedia-Archiv

Im Menü **Einstellungen** öffnet **Medien verwalten** die Bilder, Videos und Audios des Vaults. Die Liste ist in Seiten unterteilt; unter der Liste lässt sich blättern und die Anzahl pro Seite wählen. Dort kann man:

- **Dateien hinzufügen**,
- nach Namen filtern und nach Art anzeigen (alle Dateien, Medien-Objekte, Videos, Audios oder nur ungenutzte),
- eine Datei durch ein neues Medien-Objekt **ersetzen**,
- anzeigen, in welchen Notizen ein Medium verwendet wird,
- ausgewählte Medien löschen.

Medien, die in mindestens einer Notiz verwendet werden, sind als „In Verwendung“ markiert. Ungenutzte Medien lassen sich so leichter finden und löschen.

Ein Bild darf höchstens 12 MB groß sein. Video und Audio dürfen höchstens 200 MB groß sein.

In einer Notiz fügt man Medien über **Medien-Objekt einfügen** im Kontextmenü oder in der Symbolleiste ein. Dort gibt es zwei Wege: **Medien-Objekt importieren** lädt eine Datei hoch, **Neues Medien-Objekt aus Archiv** verwendet ein Bild, das bereits im Archiv liegt.

## Export

Im Menü **Weitere Funktionen** oder im Kontextmenü des Dateibaums:

- **HTML-Export** erzeugt eine HTML-Datei der Notiz. Wählt man einen Ordner, wird jede Notiz darin als HTML-Datei exportiert, also der gesamte Inhalt des Ordners.
- **Download** lädt die Notiz als Markdown-Datei herunter.
- **Download (vereinfacht)** lädt eine vereinfachte Fassung herunter.

Mehrere Einträge kommen als ZIP-Datei.

## Präsentation

**Datei präsentieren** im Menü **Weitere Funktionen** öffnet ein eigenes Fenster. Es zeigt die Notiz ohne Titelzeile und Schaltflächen. Änderungen, die man im Editor vornimmt, erscheinen dort fortlaufend, so dass das Fenster etwa auf einem zweiten Bildschirm mitlaufen kann. Der Browser muss Pop-ups für die Seite erlauben, sonst öffnet sich das Fenster nicht.

## Hell und Dunkel, Sprache

Farbschema und Sprache stellt man in den Einstellungen unter **Aussehen und Verhalten** ein (siehe [Einstellungen](einstellungen.md)).

## Abmelden

**Abmelden** steht im Benutzerbereich der Seitenleiste. Im Lesemodus ist es ein Knopf in der Titelzeile.

Zurück zur [Übersicht](index.md).
