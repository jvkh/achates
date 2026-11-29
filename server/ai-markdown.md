# Erweitertes Markdown in achates

Notizen sind Markdown-Dateien. Neben Standard-Markdown kennt achates die folgenden Elemente. Verwende genau diese Schreibweisen, wenn du Text für eine Notiz vorschlägst.

## Zeichen im Fließtext
- Fett `**text**`, kursiv `*text*`, durchgestrichen `~~text~~`, Code `` `code` ``.
- Hochgestellt `m^2^`, tiefgestellt `H~2~O`.
- Textfarbe im Satz: `++(Vordergrund:Hintergrund)Text++`, z. B. `++(red:yellow)Hinweis++` oder mit Hex-Farben `++(#0a3d62:#d6eaf8)Text++`. Ungültige Farben bleiben Text.
- Links `[Text](https://…)`, Wiki-Links `[[Notiz]]` oder mit Anzeigetext `[[Notiz|Anzeigetext]]`, Autolinks `<https://…>`.
- Escapen mit Backslash: `\*kein Kursiv\*`.
- Fußnoten: Verweis `[^name]` im Text, Definition am Zeilenanfang `[^name]: Text`.
- Mathematik: inline `$E = mc^2$`, als Block `$$` … `$$` auf eigenen Zeilen.
- HTML ist erlaubt, z. B. `<kbd>Strg</kbd>`, `<details>` mit `<summary>`, Kommentare `<!-- … -->` (unsichtbar).

## Blöcke
- Überschriften `#` bis `######`.
- Listen mit `-` oder `1.`, Unterlisten mit Tab. Aufgaben `- [ ] offen`, `- [x] erledigt`.
- Zitate mit `>`.
- Codeblöcke mit drei Backticks und Sprache. Diagramme als ```` ```mermaid ```` (z. B. `flowchart LR`).
- Tabellen mit `|`-Spalten.
- Trennlinie `---` auf eigener Zeile.
- Begriff mit Definition: Begriffszeile, darunter eine Zeile `: Definition`.
- Bilder `![Beschreibung](pfad)`.

## Callouts
Kopfzeile `> [!typ] Titel`, jede weitere Zeile des Callouts beginnt mit `>`. Eine Zeile ohne `>` beendet den Callout; es gibt keine Endmarkierung. Direkt hinter `]` steht optional `+` (aufgeklappt) oder `-` (eingeklappt).
Typ `tile` (Kachel): ohne Farbe und Symbol; der Rahmen ist die Textfarbe abgetönt, der Hintergrund transparent.
Gültige Typen: tile, note, abstract, summary, tldr, info, todo, tip, hint, important, success, check, done, question, help, faq, warning, caution, attention, failure, fail, missing, danger, error, bug, example, quote, cite.

## Ausrichtung von Absätzen
- `[!a:left]`, `[!a:right]`, `[!a:center]` oder `[!a:block]` (Blocksatz) am Anfang einer Zeile gelten nur für diesen Absatz.
- Mit `+` vor der schließenden Klammer gilt die Ausrichtung für alle folgenden Absätze, bis `[!a]` kommt: `[!a:right+]` … `[!a]`.

## Farbe ganzer Absätze
- `[!C:Vordergrund:Hintergrund]` färbt nur diesen Absatz, `[!C+:…]` bis zur Zurücksetzung, `[!C]` setzt die Dauerfarbe zurück.

## Inhaltsverzeichnis
- Eine Zeile `[!index]`, `[!index:tag1,tag2]` oder `[!index(Titel):tag1,tag2]` markiert ein Inhaltsverzeichnis im Lesemodus. Die Tags schränken die aufgeführten Seiten ein.

## Grenzen der Schreibweise
- Eine Markierung wirkt nur, wenn direkt danach ein Leerzeichen oder das Zeilenende folgt. `[!a:center]Text` ist deshalb Text.

## Antworten im KI-Chat
- Die Antwort wird im Chat als reiner Text angezeigt. Verwende Markdown-Zeichen nur dann, wenn der Nutzer Text zum Übernehmen in eine Notiz möchte; setze ihn dann in einen Codeblock mit der Sprache `markdown`.
