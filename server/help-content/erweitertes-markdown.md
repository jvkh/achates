[!a:center] # Erweitertes Markdown

Erweitertes Markdown fügt Syntax hinzu, die Standard-Markdown nicht kennt. Jede Erweiterung schaltet man einzeln in den **Editor-Einstellungen** ein oder aus. Ist sie aus, bleibt ihre Syntax gewöhnlicher Text.

In dieser Hilfe sind alle Erweiterungen eingeschaltet. Die Einstellungen dazu stehen in den Editor-Einstellungen auf den Registerkarten Text, Code, Hinweisboxen, Medien-Objekte, Popups und Trennlinien.

## Einrückung übernehmen

Einstellung unter **Editor-Einstellungen → Text**. Standard: an.

~~~markdown
Absatz ohne Einrückung.

   Absatz mit drei führenden Leerzeichen.
~~~

Absatz ohne Einrückung.

   Absatz mit drei führenden Leerzeichen.

Ist die Einstellung **Einrückung übernehmen** aus, werden führende Leerzeichen und Tabulatoren ignoriert. In Listen bleibt die Einrückung immer erhalten.

## Tabulatoren in Überschriften

Einstellung unter **Editor-Einstellungen → Text**. Standard: aus.

~~~markdown
#<Tab>Titel
####<Tab>Beispiel mit Tabulator
~~~

####	Beispiel mit Tabulator

Mit der Einstellung **Tabulatoren in Überschriften** rückt der Tabulator den Titel ein. Ohne sie wird er ausgeblendet.

## Hinweisboxen

Einstellung unter **Editor-Einstellungen → Hinweisboxen**. Standard: aus.

~~~markdown
> [!info] Titel
> Text der Hinweisbox.
~~~

> [!info] Titel
> Text der Hinweisbox.

Die Kopfzeile beginnt mit „> [!typ]“, danach folgt der Titel. Folgezeilen beginnen mit „>“; eine Zeile ohne „>“ beendet die Box.

Der Typ bestimmt Farbe und Symbol der Box. Im Editor-Menü stehen diese Typen zur Wahl:

| Typ | Bezeichnung | Typ | Bezeichnung |
|:----|:------------|:----|:------------|
| `note` | Notiz | `warning` | Warnung |
| `abstract` | Zusammenfassung | `failure` | Fehler |
| `info` | Info | `danger` | Gefahr |
| `todo` | Aufgabe | `bug` | Bug |
| `tip` | Tipp | `example` | Beispiel |
| `success` | Erfolg | `quote` | Zitat |
| `question` | Frage | `tile` | Kachel |

Der Typ „tile“ ist eine Kachel ohne Symbol und ohne eigene Farbe; der Rahmen nimmt die Textfarbe.

- „+“ hinter dem Typ öffnet die Box, „-“ klappt sie zu: „> [!tip-] Titel“.
- Ein Symbol folgt nach einem Doppelpunkt: „> [!tip:handshake] Titel“. Der Name stammt aus der Symbolbibliothek.

## Spalten

Einstellung unter **Editor-Einstellungen → Text**. Standard: aus.

~~~markdown
[!col:!200]
Linke Spalte, 200 Pixel breit.

[!colbreak:20%]
Mittlere Spalte, 20 % der Restbreite.

[!colbreak]
Rechte Spalte.

[!colend]
~~~

[!col:!200]
Linke Spalte, 200 Pixel breit.

[!colbreak:20%]
Mittlere Spalte, 20 % der Restbreite.

[!colbreak]
Rechte Spalte.

[!colend]

- Eine Zahl ohne Zeichen ist eine Breite in Pixel, eine Zahl mit „%“ ein Anteil der Restbreite. Spalten ohne Breite teilen den Rest gleichmäßig.
- „[!col|]“ zeichnet eine Trennlinie rechts neben der Spalte. Jede Spalte kann ihre eigene Linie haben.
- Ein „!“ vor der Breite, etwa „[!col:!200]“, erzwingt das Nebeneinander der Spalten. Ohne „!“ werden die Spalten auf schmalen Bildschirmen untereinander dargestellt.
- Spalten dürfen in Hinweisboxen stehen.

## Medien-Objekte mit Größe

Einstellung unter **Editor-Einstellungen → Medien-Objekte**. Standard: aus.

~~~markdown
![achates|120](/help-content/achates.png)
![achates|60x100](/help-content/achates.png)
~~~

![achates|120](/help-content/achates.png)
![achates|60x100](/help-content/achates.png)

Die Zahl nach dem „|“ ist die Breite in Pixel. Bei „Breite x Höhe“ werden beide Maße gesetzt.

Damit diese Angaben wirken, muss die Einstellung „Erweiterte Medien-Objekt-Funktionen“ eingeschaltet sein. Nur dann werden die Größen übernommen und die Werkzeuge zur Größenänderung stehen zur Verfügung. Ist die Einstellung ausgeschaltet, bleibt das Bild sichtbar, die Größenangabe wird aber ignoriert.

## Ausrichtung

Einstellung unter **Editor-Einstellungen → Text**. Standard: aus.

~~~markdown
[!a:right] Rechtsbündiger Absatz.

[!a:center+] Ab hier zentriert.

Zentrierter Absatz.

[!a] Ab hier wieder normal.
~~~

[!a:right] Rechtsbündiger Absatz.

[!a:center+] Ab hier zentriert.

Zentrierter Absatz.

[!a] Ab hier wieder normal.

- „[!a:left]“, „[!a:right]“, „[!a:center]“ und „[!a:block]“ (Blocksatz) richten den Absatz aus, zu dem die Marke gehört.
- Ein „+“ nach dem Wert gilt für alle folgenden Absätze, bis „[!a]“ steht.
- Die Marke steht am Zeilenanfang und hat ein Leerzeichen oder Zeilenende danach.
- Bilder richtet man mit „|center“ aus, etwa „![Foto](.images/foto.png|center)“.

## Hoch- und Tiefstellung

Einstellung unter **Editor-Einstellungen → Text**. Standard: aus.

~~~markdown
m^2^ und H~2~O
~~~

m^2^ und H~2~O

Innerhalb von „^…^“ und „~…~“ darf kein Leerzeichen stehen. „~~durchgestrichen~~“ bleibt Durchstreichung.

## Text- und Absatzfarben

Einstellung unter **Editor-Einstellungen → Text**. Standard: aus.

~~~markdown
++(#c0392b:#fbf0bf)Hinweis++ im Satz.

[!C:#c0392b:#fbf0bf] Ein farbiger Absatz.
~~~

++(#c0392b:#fbf0bf)Hinweis++ im Satz.

[!C:#c0392b:#fbf0bf] Ein farbiger Absatz.

- Textfarbe: „++(Vordergrund:Hintergrund)Text++“. Der erste Wert ist die Schriftfarbe, der zweite die Hintergrundfarbe. Ein „*“ statt einer Farbe lässt diese Seite unverändert, etwa „++(*:#fbf0bf)Text++“ ändert nur den Hintergrund.
- Absatzfarbe: „[!C:Vordergrund:Hintergrund] Text“ gilt nur für diesen Absatz. Mit „[!C+:…]“ gilt die Farbe für alle folgenden Absätze, bis „[!C]“ steht. Diese dauerhafte Wirkung nennt die Oberfläche „Dauerfarbe“.
- Gültig ist jede CSS-Farbe als Name, Hex-Wert oder „rgb()“. „transparent“ gibt es nicht; dafür setzt man „*“ bzw. lässt die Seite leer.

Eine ungültige Farbe entfällt, der Text bleibt sichtbar. Eine ungültige Absatzmarkierung wird als Text belassen und nicht angewendet. Unter „Ungültige Textmarkierungen suchen“ im Menü „Weitere Funktionen“ findet man solche Stellen.

## Zugeklappte Codeblöcke und Hinweisboxen

Die Pfeiltasten-Einstellungen liegen unter **Editor-Einstellungen → Hinweisboxen**, das Einklappen von Codeblöcken unter **Editor-Einstellungen → Code**. Standard: an.

~~~markdown
```python -
print("Zugeklappt")
```
~~~

```python -
print("Zugeklappt")
```

Ein „-“ hinter der Sprache (bzw. hinter dem Typ einer Hinweisbox) klappt den Block zu.

Die Pfeiltasten öffnen zugeklappte Blöcke auf zwei Wegen: die Abwärts-Taste in der Titelzeile und die Aufwärts-Taste aus der Zeile darunter. Mit dem zweiten Weg klappt der Block beim Verlassen wieder zu, wenn man nichts geändert hat. Beide Wege haben in den Editor-Einstellungen unter **Hinweisboxen** je eine eigene Einstellung: **Callout und Codeblock per Abwärts-Taste aus der Titelzeile öffnen** und **Callout und Codeblock per Aufwärts-Taste von unten öffnen**. Das Einklappen von Codeblöcken selbst steuert die Einstellung **Codeblöcke einklappen** unter **Code**.

## Zeilenumbruch in Listen

Einstellung unter **Editor-Einstellungen → Text**. Standard: aus.

~~~markdown
- Erster Punkt
  zweite Zeile desselben Punkts
~~~

- Erster Punkt
  zweite Zeile desselben Punkts

Mit der Einstellung **Return erzeugt eigene Zeile** erzeugt **Strg+Enter** oder **Alt+Enter** in einer Liste eine Zeile ohne neues Listenelement, die zum selben Punkt gehört. Ohne diese Einstellung wirkt Enter wie gewohnt und setzt ein neues Listenelement.

## Trennlinien-Stile

Einstellung unter **Editor-Einstellungen → Trennlinien**. Standard: „===“ doppelt, „---“ und „***“ einfach.

~~~markdown
===

---

***
~~~

===

---

***

Zur Wahl stehen doppelt, einfach, gestrichelt, gepunktet und ausgeblendet. Die Stile legt man unter **Editor-Einstellungen → Trennlinien** fest.

## Inhaltsverzeichnis

Diese Zeile erscheint nur in der Leseansicht eines Archivs. Die Hilfe zeigt deshalb nur den Quelltext. Dafür gibt es keine eigene Einstellung: Die Zeile wirkt immer, wenn das Archiv im Lesemodus angezeigt wird.

~~~markdown
[!index]
[!index(Titel):tag1,tag2]
~~~

Die Zeile wird zu einem Inhaltsverzeichnis, das aus dem Dateibaum entsteht. Mit „(Titel)“ setzt man eine Überschrift.

- Ohne Tags listet das Verzeichnis alle Seiten des Archivs.
- Mit Tags (durch Kommas getrennt) listet es alle Seiten, die **mindestens einen** der angegebenen Tags tragen. Groß- und Kleinschreibung spielen keine Rolle.

Im Editor bleibt die Zeile gewöhnlicher Text.

Zurück zur [Markdown-Übersicht](markdown.md) und zur [Übersicht](index.md).
