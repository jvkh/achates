# Vorlagen in achates

Eine Vorlage ist eine Markdown-Datei im Ordner „Vorlagen“. Beim Anlegen einer Notiz aus einer Vorlage ersetzt achates die Platzhalter `{% … %}` durch Werte und führt die Direktiven aus. Die Platzhalter stehen direkt im Text der Vorlage.

## Werte
- `{% now "Format" %}`: aktuelles Datum und Uhrzeit. Ohne Format gilt YYYY-MM-DD.
- `{% filedate "Format" %}`: Erstellungsdatum der neuen Datei.
- `{% title %}`: Titel der Notiz (im Textkörper; nicht in Direktiven).
- `{% tags %}`: Tags der Vorlage, kommagetrennt.
- `{% status %}`: Status der Vorlage.
- `{% summary %}`: Beschreibung der Vorlage.

Das Format besteht aus Zeichen, die ersetzt werden: YYYY, YY (Jahr), MMMM, MMM, MM, M (Monat; MMMM ist der deutsche Monatsname), dddd, ddd, dd (Wochentag), DD, D (Tag), HH, H (Stunde 0–23), hh, h (Stunde 1–12), mm, m (Minute), ss, s (Sekunde), A, a (AM/PM). Text in eckigen Klammern bleibt wörtlich: `[am] D. MMMM`. Alle anderen Zeichen bleiben.

## Direktiven (stehen für sich, erzeugen keinen Text)
- `{% set-filename "Ordner/Name" %}`: Dateiname. „/“ legt Ordner an. Die Endung .md wird ergänzt, falls sie fehlt. Ist der Name schon vergeben, hängt achates „-2“, „-3“ usw. an.
- `{% set-title "Titel" %}`: Titel der Notiz.
- `{% set-status Entwurf %}`: Status. Erlaubt sind nur Entwurf, Überarbeitung, Freigegeben, Veraltet; sonst bleibt der Status leer.
- `{% set-icon "Name" %}`: Symbol der Datei, z. B. calendar, book, star, note, idea, work.
- `{% set-path-icons "a/b/c" %}`: Symbole der Ordner. c ist das Symbol der Datei, b das des Ordners der Datei, a das des Ordners darüber. Leere Namen ändern nichts.
- `{% set-cursor %}` setzt die Schreibmarke an diese Stelle; `{% set-cursor 4, 2 %}` setzt sie auf Spalte 4, Zeile 2 des Textkörpers.

In den Anführungszeichen einer Direktive sind nur `now`, `filedate`, `tags`, `status` und `summary` erlaubt, in geschweifter Form: `"Sitzung {now "D. MMMM YYYY"}"`. `title` ist dort nicht erlaubt.

## Zeilen
Eine Zeile, die nur aus Platzhaltern besteht und nach dem Ersetzen leer ist, entfällt ganz.

## Beispiel
```
{% set-filename "Protokolle/{now "YYYY"}/Sitzung {now "YYYY-MM-DD"}" %}
{% set-title "Sitzung vom {now "D. MMMM YYYY"}" %}
{% set-status Entwurf %}
{% set-icon "calendar" %}
{% set-path-icons "Arbeit/Protokolle/calendar" %}
# {% title %}

Datum: {% now "DD.MM.YYYY, HH:mm" %}
Teilnehmer:
{% set-cursor %}
```

## Regeln
- Jeder Platzhalter ist `{% name %}` oder `{% name "Text" %}`. Anführungszeichen sind bei Text mit Leerzeichen Pflicht.
- Ein `{%` ohne schließendes `%}` ist ein Fehler.
- `set-filename` darf nicht aus dem Vault hinausführen (keine „..“-Teile).
