[!a:center] # Vorlagen mit Ersetzungen

Vorlagen sind Notizen im Systemordner **Vorlagen**. Dieser Ordner ist kein [Archiv](archiv.md). Seine Vorlagen stehen in jedem Archiv zur Verfügung. Der Ordner ist oben angeheftet und lässt sich über **Vorlagen anzeigen** im Menü des Dateibaums ein- und ausblenden. Er kann nicht gelöscht oder verschoben werden.

## Vorlage anlegen

Eine Vorlage ist eine Notiz im Ordner **Vorlagen** oder in einem Unterordner. Man legt sie an, indem man im Ordner **Vorlagen** über **Neue Datei** eine Notiz erstellt und darin den Text schreibt. Platzhalter und Direktiven (siehe unten) werden erst beim Einfügen ersetzt; in der Vorlage selbst bleiben sie stehen.

## Vorlage einfügen

**Aus Vorlage einfügen** im Werkzeug oder im Kontextmenü des Dateibaums öffnet ein Menü mit allen Vorlagen. Unterordner erscheinen als Untermenüs. Die neue Notiz entsteht im aktuellen Ordner. Ist der Dateiname schon vergeben, hängt die Anwendung „-2“, „-3“ usw. an.

## Platzhalter

Platzhalter stehen in doppelten geschweiften Klammern mit Prozentzeichen, zum Beispiel „{% now %}“. Beim Einfügen werden sie ersetzt. Beispiele beziehen sich auf den 2. November 2026, 14:05 Uhr (ein Montag).

### Werte

| Platzhalter | Ergebnis |
| --- | --- |
| „{% now %}“ | 2026-11-02 |
| „{% now "DD.MM.YYYY, HH:mm" %}“ | 02.11.2026, 14:05 |
| „{% now "D. MMMM YYYY" %}“ | 2. November 2026 |
| „{% now "dddd, D. MMM" %}“ | Montag, 2. Nov |
| „{% now "h:mm A" %}“ | 2:05 PM |
| „{% now "[am] D. MMMM" %}“ | am 2. November |
| „{% filedate "…" %}“ | Erstellungsdatum der neuen Datei, gleiches Format wie „now“ |
| „{% title %}“ | Titel der Notiz; ohne Angabe der Dateiname ohne „.md“ |
| „{% tags %}“ | Tags der Vorlage, kommagetrennt |
| „{% status %}“ | Status der Vorlage |
| „{% summary %}“ | Kurzbeschreibung der Vorlage |

„tags“, „status“ und „summary“ stammen aus den Metadaten der **Vorlage**, nicht der neuen Notiz.

### Datumsformate

| Zeichen | Bedeutung |
| --- | --- |
| „YYYY“, „YY“ | Jahr vierstellig, zweistellig |
| „MMMM“, „MMM“, „MM“, „M“ | Monat ausgeschrieben, kurz, zweistellig, ohne Null |
| „dddd“, „ddd“, „dd“ | Wochentag ausgeschrieben, kurz, sehr kurz (deutsch) |
| „DD“, „D“ | Tag zweistellig, ohne Null |
| „HH“, „H“ | Stunde 0 bis 23 |
| „hh“, „h“ | Stunde 1 bis 12 |
| „mm“, „m“, „ss“, „s“ | Minuten und Sekunden |
| „A“, „a“ | AM/PM bzw. am/pm |

Text in eckigen Klammern bleibt wörtlich.

## Direktiven

Direktiven erzeugen keinen Text. Sie setzen Eigenschaften der neuen Notiz oder der Einfügestelle und werden beim Einfügen nicht in den Text übernommen.

- „{% set-filename "Ordner/Name" %}“: Dateiname. Ein Schrägstrich legt Unterordner an, „.md“ wird ergänzt. „..“ ist verboten. Beispiel: „{% set-filename "Protokolle/{now "YYYY"}/Sitzung" %}“ ergibt „Protokolle/2026/Sitzung.md“.
- „{% set-title "Titel" %}“: Titel der Notiz. Beispiel: „{% set-title "Sitzung vom {now "D. MMMM YYYY"}" %}“ ergibt „Sitzung vom 2. November 2026“.
- „{% set-status Entwurf %}“: Status. Erlaubt sind Entwurf, Überarbeitung, Freigegeben und Veraltet. Andere Werte setzen keinen Status.
- „{% set-icon "calendar" %}“: Symbol der Datei, mit dem Namen aus der Symbolauswahl.
- „{% set-path-icons "Arbeit/Protokolle/calendar" %}“: Setzt Symbole für die Datei und die Ordner darüber in einem Zug. Der letzte Name ist das Symbol der Datei, der vorletzte das Symbol des Ordners, in dem sie liegt, der davor das Symbol des Ordners darüber. Im Beispiel bekommt die Datei „calendar“, ihr Ordner „Protokolle“ und der Ordner „Arbeit“ je ihr Symbol. Leere Namen ändern nichts. Steht zusätzlich „set-icon“ in der Vorlage, gilt für die Datei das Symbol aus „set-path-icons“.
- „{% set-cursor %}“: Cursor an diese Stelle setzen. „{% set-cursor 4, 2 %}“ setzt ihn auf Spalte 4, Zeile 2 des Textes. Ohne diesen Baustein steht der Cursor am Ende.

Innerhalb der Anführungszeichen einer Direktive (etwa bei „set-filename“ oder „set-title“) darf man keine „{% … %}“-Platzhalter verwenden. Stattdessen schreibt man die Werte in geschweiften Klammern: erlaubt sind „{now …}“, „{filedate …}“, „{tags}“, „{status}“ und „{summary}“, zum Beispiel „Sitzung {now "D. MMMM YYYY"}“. „{% title %}“ ist dort nicht erlaubt.

## Zeilen, die leer werden

Eine Zeile, die nach dem Ersetzen nur aus Leerraum besteht, wird entfernt. Das gilt auch für Zeilen, die nur einen Direktiven-Baustein enthalten.

## Fehler

Ein unbekannter Platzhalter, ein „{%“ ohne „%}“ oder ein ungültiger Dateiname führt zu einer Fehlermeldung mit der Zeilennummer. Dann wird nichts eingefügt, und die Oberfläche meldet „Vorlage konnte nicht eingefügt werden“.

## Vorlagenbausteine im Editor

In einer Vorlage öffnet **Strg+T** die Auswahl der Vorlagenbausteine. **Strg+I** fügt einen Symbolnamen ein. Beide Tastenkürzel wirken nur im Ordner Vorlagen. Eine vollständige Übersicht zeigt der Eintrag **Vorlagenbausteine** im Menü Einstellungen.

Zurück zur [Übersicht](index.md).
