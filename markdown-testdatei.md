# Testdatei: alle Markdown-Elemente

Diese Datei enthält jedes Element, das der Editor kennt, damit du Darstellung, Editor und HTML-Export durchtesten kannst. Bitte schalte alle erweiterten Markdownregeln ein.

---

## 1. Überschriften

# Überschrift Ebene 1
## Überschrift Ebene 2
### Überschrift Ebene 3
#### Überschrift Ebene 4
##### Überschrift Ebene 5
###### Ebene 6 (sollte als Text erscheinen)

Überschrift mit geschlossenen Hashes ##  Geschlossen ##

## 2. Fließtext und Inline-Formatierung

Normaler Text mit **fettem Text**, *kursivem Text* und ~~durchgestrichenem Text~~.

Kombiniert: **fett und *kursiv* darin**, und ~~**fett durchgestrichen**~~.

Inline-Code: `const x = 42;` mitten im Satz.

Hochgestellt: m^2^ und Wasser H~2~O (wenn Super-/Subscript aktiv ist).

Text mit Farbe: ++(red:yellow)so sieht ein Farbbereich aus++ und ++(#0a3d62:#d6eaf8)mit Hex-Farben++.

Ungültige Farbe zum Testen: ++(nichtfarbe:blau)ungültig++.

Verschachtelte Farbklammern: ++(navy:(lightblue))Klammern in Farbe++.

Link: [Achates auf GitHub](https://github.com) und Link mit Titel [Beispiel](https://example.com "Titel").

Wiki-Link: [[Andere Notiz]] und Wiki-Link mit Anzeigetext: [[Andere Notiz|Anzeigetext]].

Autolink: <https://example.org>

Escaping: \*kein Kursiv\* und \`kein Code\`.

Emoji und Sonderzeichen: ✓ ✗ → ← ≈ ≠ € § ß ä ö ü

## 3. Textausrichtung

Diese Zeile ist linksbündig (Standard).

[!a:center] Diese Zeile ist zentriert.

[!a:right] Diese Zeile ist rechtsbündig.

[!a:block] Diese Zeile ist im Blocksatz. Ein langer Text, damit man die Verteilung der Wörter über die volle Breite sehen kann. Noch ein paar Wörter hinzufügen, damit die Zeile umbricht und der Blocksatz sichtbar wird.

[!a:left] Zurück zu linksbündig.

Dauerausrichtung wie bei den Farben: "+" vor dem "]" ([!a:right+]) gilt für alle folgenden Absätze, bis [!a] kommt.

[!a:right+] Ab hier sind Absätze rechtsbündig.

Auch dieser Absatz bleibt rechtsbündig.

[!a:center] Einzelne Zeile zentriert; danach gilt wieder die Dauerausrichtung.

Wieder rechtsbündig.

[!a] Ab hier wieder linksbündig.

Eine Ausrichtung ohne "+" gilt nur für ihre eigene Zeile, auch auf einer Leerzeile: der Absatz danach bleibt linksbündig.

[!a:right]

Dieser Absatz ist linksbündig.

## 4. Textfarben als Zeilenfarbe

[!C:red:#fff0f0] Einzelzeile in Rot auf hellrotem Hintergrund (gilt nur für diesen Absatz).

Dieser Absatz ist wieder normal.

[!C+:blue:#eef6ff] Dauerfarbe: ab hier bleiben Absätze blau, bis sie zurückgesetzt wird.

Zweiter Absatz in Dauerfarbe.

- Auch Listenpunkte erben die Dauerfarbe? (Prüfen, Verhalten laut Leseansicht)

[!C] Dauerfarbe zurückgesetzt. Dieser Absatz ist wieder normal.

Ungültige Zeilenfarbe: [!C:keinefarbe:xyz] Text mit ungültiger Farbe.

## 5. Zitate

> Ein einfaches Zitat.
> Die zweite Zeile desselben Zitats.

> Verschachteltes Zitat:
>> Innerhalb des Zitats.
>>> Noch tiefer.

> ## Überschrift im Zitat
> - Liste im Zitat
> - Noch ein Punkt
>
> **Fett** im Zitat.

## 6. Listen

### Ungeordnet

- Punkt A
- Punkt B
  - Unterpunkt B1
  - Unterpunkt B2
    - Tiefer verschachtelt
- Punkt C

* Stern als Marker
+ Plus als Marker

### Geordnet

1. Erster Punkt
1. Zweiter Punkt
   1. Unterpunkt 2.1
   1. Unterpunkt 2.2
1. Dritter Punkt

1. Startet bei 5
1. Weiter bei 6

1) Klammer-Variante
1) Zweiter Punkt

### Aufgabenliste

- [ ] Offene Aufgabe
- [x] Erledigte Aufgabe
- [X] Erledigt mit großem X
	- [ ] Unteraufgabe offen
	- [x] Unteraufgabe erledigt

### Listen mit Absätzen und Formatierung

- **Fett** und `Code` in einem Punkt
- Link im Punkt: [Beispiel](https://example.com)
- Punkt mit Farbe ++(darkgreen:#e8f8e8)grün unterlegt++

- Punkt nach Leerzeile
	Fortsetzung der Zeile mit Einrückung mit Tab. Der Absatz sollte in der nächsten Zeile fortgesetzt werden und die Einrückung soll beibehalten bleiben.

## 7. Trennlinien

Doppelte Linie (===):

===

Einfache Linie (---):

---

Eine Trennlinie mit Abstand:

***

## 8. Codeblöcke

Einfacher Codeblock ohne Sprache:

```
Reiner Text
  mit Einrückung
```

Mit Sprache (Syntax-Highlighting):

```typescript
interface Notiz {
  pfad: string;
  inhalt: string;
}

const laden = async (pfad: string): Promise<Notiz> => {
  return {pfad, inhalt: ''};
};
```

```python
def gruss(name: str) -> str:
    return f"Hallo {name}"

print(gruss("Welt"))
```

```bash
echo "Shell-Beispiel"
ls -la
```

Mit Tilden statt Backticks:

~~~json
{"schlüssel": "wert", "zahl": 3}
~~~

Eingeklappter Codeblock (Marker `-`, standardmäßig zu):

```- typescript
const versteckt = true;
console.log(versteckt);
```

Aufgeklappter Codeblock (Marker `+`):

```+ html
<div class="beispiel">Hallo</div>
```

Codeblock mit Backticks im Inhalt:

````markdown
```innen
Ein Codeblock im Codeblock.
```
````

### Mermaid-Diagramme

Ablaufdiagramm:

```mermaid
flowchart LR
  A[Start] --> B{Entscheidung}
  B -->|ja| C[Ende]
  B -->|nein| D[Wiederholen]
  D --> B
```

Sequenzdiagramm:

```mermaid
sequenceDiagram
  participant Nutzer
  participant App
  participant Server
  Nutzer->>App: Notiz öffnen
  App->>Server: GET /api/note
  Server-->>App: Inhalt
  App-->>Nutzer: Canvas zeichnen
```

Klassendiagramm:

```mermaid
classDiagram
  class Notiz {
    +String pfad
    +String inhalt
    +speichern()
  }
  class Ordner
  Ordner "1" o-- "*" Notiz
```

Zustandsdiagramm:

```mermaid
stateDiagram-v2
  [*] --> Entwurf
  Entwurf --> Überarbeitung: Feedback
  Überarbeitung --> Freigegeben: geprüft
  Freigegeben --> [*]
```

Tortendiagramm:

```mermaid
pie title Notizen nach Status
  "Freigegeben" : 42
  "In Arbeit" : 25
  "Entwurf" : 13
```

Gantt-Diagramm:

```mermaid
gantt
  title Ablauf
  dateFormat YYYY-MM-DD
  section Planung
  Konzept      :a1, 2026-01-01, 5d
  Abstimmung   :after a1, 3d
  section Umsetzung
  Entwicklung  :2026-01-12, 10d
```

Eingeklappter Mermaid-Block (Marker `-`):

```- mermaid
flowchart TD
  X[Versteckt] --> Y[Sichtbar nach Aufklappen]
```

Ungültige Syntax zum Testen der Fehlerbehandlung:

```mermaid
flowchart LR
  A --> --> B
```

Mermaid-Block ohne Inhalt:

```mermaid
```

## 9. Bilder

![Platzhalter-Bild](https://placehold.co/300x120/png)

Bild mit Breite: ![Breite 200](https://placehold.co/200x100/png|200)

Bild mit Breite und Höhe: ![Groß|400x150](https://placehold.co/400x150/png)

Bild mit Alt-Text, ohne Größenangabe: ![Nur Alt-Text](https://placehold.co/150x150/png)

Lokales Bild (Pfad anpassen): ![Lokal](./bild.png)

## 10. Callouts

Ein Callout beginnt mit einer Kopfzeile `> [!typ]`. Direkt hinter der `]` kann ein `+` (aufgeklappt) oder `-` (eingeklappt) stehen. Jede weitere Zeile des Callouts beginnt mit `>`. Eine Zeile ohne `>` beendet den Callout. Es gibt keine Endmarkierung.

> [!note] Notiz
> Dies ist eine Notiz mit Standardfarbe.

> [!info] Info
> Informationstext mit **Fett** und `Code`.

> [!tip] Tipp
> Ein hilfreicher Hinweis.

> [!important] Wichtig
> Etwas Wichtiges.

> [!success] Erfolg
> Hat geklappt.

> [!question] Frage
> Was passiert hier?

> [!warning] Warnung
> Vorsicht vor diesem Schritt.

> [!danger] Gefahr
> Nicht ausführen.

> [!failure] Fehler
> Das schlug fehl.

> [!example] Beispiel
> Ein Beispiel.

> [!quote] Zitat
>> Ein Zitat im Callout.

> [!todo] Aufgabe
> - [ ] Eine Aufgabe im Callout

Callout ohne Titel:

> [!note]
> Nur Inhalt, kein Titel.

Callout mit Marker `+` (aufgeklappt) und `-` (eingeklappt):

> [!tip]+ Aufgeklappt
> Sichtbarer Inhalt.

> [!warning]- Eingeklappt
> Versteckter Inhalt.

Callout in eigener Farbe:

> [!info] [!C:white:#2b6cb0] Titel in Farbe
> Inhalt des Callouts.

Callout mit Ausrichtung:

> [!info] Mit Ausrichtung
> [!a:center] Zentrierter Callout
> Text zentriert.

Callout mit Zeilenfarbe im Inhalt:

> [!note] Farbe im Inhalt
> [!C:darkred:#ffe6e6] Diese Zeile ist rot.
> Diese nicht.

Verschachtelte Callouts (jede Ebene hat ihr eigenes `>`):

> [!note] Außen
> Text außen.
>
> > [!warning] Innen
> >Text innen.
>
> Wieder außen.

Eingerückter Callout (Einrückung nur vor dem `>` der Kopfzeile, die Folgezeile ist anders eingerückt):

	> [!tip] Eingerückt
	> Folgezeile mit anderer Einrückung.

Callout endet bei der ersten Zeile ohne `>`:

> [!tip] Endet hier
> Inhalt.
Diese Zeile steht nach dem Callout.

Keine Kennung ohne Leerzeichen dahinter, daher kein Callout (sondern ein Zitat):

> [!tip]Kein Callout, weil kein Leerzeichen folgt.
> Text.

Unbekannter Callout-Typ (sollte als normales Zitat erscheinen):

> [!unbekannt] Kein gültiger Typ
> Text.

## 11. Schreibweisen zum Testen der Grenzfälle

Zwei Sternchen ohne Schluss: **offen

Sternchen im Wort: 2*3*4

Tilde allein: ~ kein Strich

Backtick ohne Schluss: `offen

Ligatur-Test: >= <= != => ->

Ein Zitat-Zeichen mitten im Text > ist kein Zitat.

Pipe-Zeichen | einzeln im Text.

Leerzeile

    Eingerückter Block (Codeblock nach Markdown-Regel, vier Leerzeichen)

Zeile mit Zeilenumbruch am Ende  
(zwei Leerzeichen am Ende, harter Umbruch)

Zeile mit Backslash-Umbruch\
Fortsetzung.

Präfixe brauchen ein Leerzeichen dahinter (Ausnahme: das Zitat `>`). Ohne Leerzeichen bleibt es Text:

#Kein Titel, weil kein Leerzeichen nach der Raute folgt.

[!a:right]Kein Ausrichtungsmarker, weil kein Leerzeichen folgt.

[!C:red:#fff0f0]Keine Farbe, weil kein Leerzeichen folgt.

-Kein Listenpunkt, weil kein Leerzeichen folgt.

- [x]Kein erledigtes Kästchen, weil kein Leerzeichen folgt.

[^kein]:Keine Fußnoten-Definition, weil kein Leerzeichen folgt.

Leere Präfixe am Zeilenende (wie in Obsidian): eine leere Überschrift und ein leerer Listenpunkt.

#

-

## 12. Tabellen

| Links      | Mitte     | Rechts |
|:-----------|:---------:|-------:|
| Text       | **fett**  |      1 |
| `Code`     | *kursiv*  |     22 |
| [Link](https://example.com) | ~~durch~~ | 333 |

Einfache Tabelle:

| Spalte A | Spalte B |
|---|---|
| 1 | 2 |
| 3 | 4 |

## 13. HTML-Elemente

<kbd>Strg</kbd> + <kbd>C</kbd>

<details>
<summary>Aufklappbares HTML-Element</summary>

Versteckter Inhalt.

</details>

Kommentar (sollte unsichtbar sein):

<!-- Dieser Kommentar sollte nicht sichtbar sein. -->

## 14. Fußnoten und Definitionen

Text mit Fußnote[^1] und zweiter Fußnote[^notiz].

[^1]: Inhalt der ersten Fußnote.
[^notiz]: Benannte Fußnote mit **Formatierung**.

Begriff
: Definition des Begriffs.

## 15. Mathematik (falls unterstützt)

Inline: $E = mc^2$

Block:

$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$

## 16. Abschluss

Letzter Absatz mit Link zurück zum Anfang: [Zur Überschrift 1](#1-überschriften) und zu Abschnitt 10: [Callouts](#10-callouts).
