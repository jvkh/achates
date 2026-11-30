[!a:center] # Markdown

Jedes Beispiel zeigt zuerst den Quelltext und darunter das Ergebnis. Die Erweiterungen, die man in den Editor-Einstellungen ein- und ausschaltet, stehen auf der Seite [Erweitertes Markdown](erweitertes-markdown.md).

## Überschriften

~~~markdown
# Ebene 1
## Ebene 2
### Ebene 3
#### Ebene 4
~~~

#### Ebene 4

Bis zu sechs „#“ ergeben Ebenen 1 bis 6. Das Leerzeichen nach den „#“ ist Pflicht. Sieben „#“ ergeben keine Überschrift.

## Hervorhebung

~~~markdown
**fett**, *kursiv*, ~~durchgestrichen~~
\*kein Kursiv\*
~~~

**fett**, *kursiv*, ~~durchgestrichen~~
\*kein Kursiv\*

Ein „\“ vor einem Satzzeichen macht es zu gewöhnlichem Text.

## Listen

~~~markdown
- Aufzählung
- zweiter Punkt
  - Unterpunkt

1. Nummerierung
2. weiter
~~~

- Aufzählung
- zweiter Punkt
  - Unterpunkt

1. Nummerierung
2. weiter

Als Aufzählungszeichen gelten „-“, „+“ und „*“. Nummeriert wird mit „1.“ oder „1)“. Unterpunkte entstehen durch Einrückung. Enter setzt in einer Liste das Aufzählungszeichen fort.

### Aufgaben

~~~markdown
- [ ] offen
- [x] erledigt
- [+] fest erledigt
- [-] fest offen
~~~

- [ ] offen
- [x] erledigt
- [+] fest erledigt
- [-] fest offen

„[+]“ und „[-]“ sind feste Zustände. In der Leseansicht lassen sie sich nicht anklicken; geändert werden sie nur im Text. „[ ]“ und „[x]“ dagegen lassen sich in der Leseansicht anklicken.

## Zitate

~~~markdown
> Ein Zitat.
>> Ein verschachteltes Zitat.
~~~

> Ein Zitat.
>> Ein verschachteltes Zitat.

## Code

~~~markdown
Inline-Code steht in `einfachen Backticks`.
~~~

Inline-Code steht in `einfachen Backticks`.

Ein Codeblock beginnt mit drei oder mehr Backticks oder Tilden am Zeilenanfang. Die Sprache steht direkt dahinter.

~~~markdown
```python
print("Hallo")
```
~~~

```python
print("Hallo")
```

Hervorgehoben werden JavaScript, TypeScript, JSON, Python, CSS, XML/HTML, Bash, SQL, YAML, Markdown, Diff und PHP. Andere Sprachen erscheinen einfarbig. Markierungen innerhalb eines Codeblocks werden nicht ausgewertet.

## Links

~~~markdown
[Text](https://example.org)
[Erweitertes Markdown](erweitertes-markdown.md)
[Zu den Listen](#Listen)
[[Notiz]]
[[Notiz|anderer Text]]
[[Notiz#Abschnitt]]
~~~

[Text](https://example.org)
[Erweitertes Markdown](erweitertes-markdown.md)
[Zu den Listen](#Listen)

- Externe Links öffnen sich im Browser. „mailto:“-Links funktionieren ebenso.
- Relative Pfade sind von der aktuellen Notiz aus gerechnet.
- „#Überschrift“ springt zu einer Überschrift in derselben Notiz.
- Wiki-Links „[[Notiz]]“ verweisen über den Namen ohne „.md“. Groß- und Kleinschreibung spielen keine Rolle. Gibt es mehrere Notizen mit demselben Namen, gewinnt der Ordner der verlinkenden Notiz. Ein nicht gefundenes Ziel meldet die Anwendung.

Die Wiki-Links brauchen die Notizen des Archivs und sind deshalb nicht als Beispiel gerendert.

## Bilder und Medien

~~~markdown
![Logo](/help-content/achates.png)
~~~

![Logo](/help-content/achates.png)

~~~markdown
![Tunnel [50 fps].mp3](.images/tunnel.mp3)
~~~

Die Dateiendung bestimmt die Art: Bild, Video („.mp4“, „.webm“) oder Audio („.mp3“, „.m4a“, „.wav“, „.flac“). Das Audio-Beispiel zeigt nur den Quelltext, weil die Hilfe keine Mediendateien enthält. Der Pfad ist relativ zur Notiz oder beginnt mit „/“ und ist dann von der Archivwurzel aus gerechnet. Medien legt man im Ordner „.images/“ ab. Erkannt werden nur Dateien direkt in diesem Ordner, nicht solche in Unterordnern.

## Tabellen

~~~markdown
| Links | Mitte | Rechts |
|:------|:-----:|-------:|
| Text  | 3,5   | 12     |
| **fett** | *kursiv* | 7 |
~~~

| Links | Mitte | Rechts |
|:------|:-----:|-------:|
| Text  | 3,5   | 12     |
| **fett** | *kursiv* | 7 |

Der Doppelpunkt in der Trennzeile steuert die Ausrichtung: „:---“ links, „:---:“ zentriert, „---:“ rechts.

## Trennlinien

~~~markdown
---

***

===
~~~

---

***

===

Eine Zeile mit mindestens drei dieser Zeichen ist eine Trennlinie, auch „===“. Den Stil stellt man unter **Editor-Einstellungen → Trennlinien** ein (siehe [Einstellungen](einstellungen.md)).

## Fußnoten

~~~markdown
Ein Satz mit einer Fußnote.[^1]

[^1]: Der Text der Fußnote.
~~~

Ein Satz mit einer Fußnote.[^1]

[^1]: Der Text der Fußnote.

## Mathematik

~~~markdown
Inline: $E = mc^2$

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$
~~~

Inline: $E = mc^2$

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

Formeln setzt KaTeX. Bei Inline-Formeln darf direkt nach dem öffnenden „$“ kein Leerzeichen stehen, und auf das schließende „$“ folgt keine Ziffer. So bleibt „5 $ und 10 $“ gewöhnlicher Text.

## Diagramme

~~~markdown
```mermaid
flowchart LR
  Notiz --> Vorlage --> Ergebnis
```
~~~

```mermaid
flowchart LR
  Notiz --> Vorlage --> Ergebnis
```

Ein Codeblock mit der Sprache „mermaid“ wird als Diagramm gezeichnet. Bei einem Syntaxfehler erscheint der Quelltext.

## Escapes

~~~markdown
\[kein Link](Ziel)
Im `Inline-Code` bleibt \ unverändert.
~~~

\[kein Link](Ziel)
Im `Inline-Code` bleibt \ unverändert.

Im Codeblock und im Inline-Code gelten keine Escapes; dort bleibt der Backslash stehen.

Zurück zur [Übersicht](index.md).
