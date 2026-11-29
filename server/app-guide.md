# Anwendungshilfe achates

Diese Beschreibung gilt für die Bedienung der Anwendung. Sie ist nach Abschnitten gegliedert; jeder Abschnitt beginnt mit einer Überschrift der Ebene 2. Die Syntax der Notizen steht in der Markdown-Referenz, nicht hier.

## Anmeldung und Sitzung
- Die Anmeldung ist für Vault und API nötig. Der Benutzername und das Passwort werden auf dem Server geprüft; mit aktivierter Zwei-Faktor-Authentifizierung kommt ein Code aus der Authentifizierungs-App dazu.
- Die Anmeldung hat nur einen Knopf. Ob bearbeitet oder gelesen wird, bestimmt die Adresse: „/edit“ bearbeitet, „/“ zeigt die Archivauswahl, „/<Archivname>“ liest dieses Archiv. Leser können „/edit“ nicht öffnen.
- Eine Sitzung läuft nach einer Stunde ohne Aktivität ab. Danach erscheint die Anmeldung erneut.
- Nach 5 Fehlversuchen mit demselben Benutzernamen ist dieser 15 Minuten gesperrt.
- Abmelden beendet die Sitzung. Ein als vertrauenswürdig gemerktes Gerät bleibt für die eingestellte Anzahl Tage ohne Code.

## Sprache
- Die Oberfläche gibt es auf Deutsch und Englisch.
- Die Sprache steht im Menü Einstellungen unter „Aussehen und Verhalten“. Die Wahl wird pro Benutzer gespeichert.
- Ohne gespeicherte Sprache wird die Browsersprache verwendet.

## Aussehen und Verhalten
- Hell- und Dunkelmodus sowie der Zustand der Seitenleiste werden pro Benutzer gespeichert.
- Die Einstellungen für den Editor stehen unter „Editor-Einstellungen“.

## Dateien und Ordner
- Links ist der Dateibaum mit aufklappbaren Ordnern.
- Neue Notizen und Ordner legt man über „Neue Notiz“ und „Neuer Ordner“ an, auch im Kontextmenü des Dateibaums.
- Mit den Pfeiltasten im Dateibaum wählt man Einträge aus. Mit den Pfeiltasten nach links und rechts klappt man Ordner zu oder auf.
- Notizen sind Markdown-Dateien im Vault des Benutzers. Geöffnete Notizen werden beim Speichern als Datei geschrieben und im Index aktualisiert.
- Änderungen an Dateien außerhalb von achates werden beim nächsten Laden des Arbeitsbereichs erkannt. Eine automatische Überwachung gibt es nicht.

## Löschen und Papierkorb
- Gelöschte Notizen und Ordner landen im Papierkorb, nicht sofort auf der Festplatte.
- Im Papierkorb kann man Einträge wiederherstellen oder endgültig löschen. Der Papierkorb lässt sich auch komplett leeren; das lässt sich nicht rückgängig machen.
- Eine Wiederherstellung schlägt fehl, wenn am ursprünglichen Ort schon ein gleichnamiger Eintrag existiert.

## Suche und Schnellwechsel
- Die Dateisuche findet Notizen über Dateinamen und Metadaten. Das Feld „Inhalt“ durchsucht den Volltext.
- Die Ergebnisliste zeigt höchstens 100 Treffer. Bei mehr Treffern sollte man die Suche eingrenzen.
- Der Schnellwechsel öffnet eine Notiz über ihren Titel. Tastenkürzel: Strg/⌘ + O.
- In einer offenen Notiz sucht man mit Strg/⌘ + F. Suchen und Ersetzen liegt auf Strg/⌘ + H.

## Gliederung und Backlinks
- Die Gliederung listet die Überschriften der offenen Notiz und springt zu der gewählten Stelle.
- Backlinks zeigen alle Notizen, die auf die aktuelle Notiz verlinken. Gefunden werden Markdown-Links und Wiki-Links `[[…]]`.
- Ein Bild im Bildarchiv zeigt, in welchen Notizen es verwendet wird.

## Bildarchiv
- Das Bildarchiv steht im Menü Einstellungen. Dort kann man Bilder hinzufügen, durch neue Dateien ersetzen oder nicht mehr benötigte Bilder löschen.
- Bilder, die noch in einer Notiz verwendet werden, lassen sich nicht löschen.

## Lesemodus
- Der Lesemodus zeigt Notizen als formatierte Ansicht ohne Bearbeitung.
- Ein Archiv liest man über „/<Archivname>“. Die Startseite des Archivs listet Notizen mit dem Tag „root“. Eine Suche in diesem Archiv ist ebenfalls dort möglich.
- Auf „/“ erscheinen die Archive, die man lesen darf, als Kacheln.
- Das Symbol in der Titelzeile zeigt das Archivbild oder Icon. Ist eine Info-Datei hinterlegt, öffnet ein Klick auf das Symbol sie in einem Dialog.
- Die Pfeiltasten nach links und rechts blättern im Verlauf.
- Eine Zeile `[!index]` zeigt im Lesemodus ein Inhaltsverzeichnis. Mit Tags wird die Liste eingeschränkt.

## Präsentation und Export
- Eine Notiz lässt sich als Präsentation in einem eigenen Fenster zeigen. Der Browser muss dafür Pop-ups für die Seite erlauben.
- Über „Exportieren“ erzeugt man eine HTML-Datei aus der Notiz.

## Vorlagen
- Vorlagen liegen im Ordner „Vorlagen“. Beim Anlegen einer Notiz aus einer Vorlage werden Platzhalter ersetzt.
- Die Vorlagenbausteine stehen im Menü Einstellungen. Sie zeigen die Platzhalter und die Datumsformate.
- In Vorlagen fügt Strg + T einen Vorlagenbaustein am Cursor ein, Strg + I einen Symbolnamen.

## Tastenkürzel
- Strg/⌘ + K zeigt alle Tastenkürzel.
- Strg/⌘ + O: Schnellwechsel. Strg/⌘ + F: in der Notiz suchen. Strg/⌘ + H: suchen und ersetzen.
- Strg + 3: Werkzeugleiste fokussieren. Escape schließt einen Dialog oder ein Menü.

## Einstellungen-Menü
- Das Menü „Einstellungen“ in der Kopfzeile enthält: Info, Editor-Einstellungen, Aussehen und Verhalten, KI-Einstellung, Bildarchiv verwalten, Tastenkürzel und Vorlagenbausteine.

## KI-Einstellung und KI-Chat
- In der KI-Einstellung hinterlegt man den Schlüssel eines Anbieters (Claude, ChatGPT, Gemini oder Mistral) und wählt das Modell. Es ist immer nur eine KI aktiv.
- Die Schlüssel werden verschlüsselt gespeichert und nicht wieder angezeigt. Nach dem Speichern kann man die Modelle aktualisieren.
- Der Zugriff der KI auf Notizen lässt sich getrennt für Dateien (Volltext-Auszüge) und Datenbank (Verzeichnis mit Pfad, Titel, Status, Tags und Beschreibung) ausschalten.
- Jede Frage im KI-Chat wird vom Anbieter nach Tokens abgerechnet. Die Kosten stehen im Konto des Anbieters.
- Der Chat-Verlauf bleibt gespeichert, bis man ihn ausdrücklich löscht.
- Die Eingabe sendet man mit Enter; Umschalt+Enter macht eine neue Zeile.
- Die KI kann diese Anwendungshilfe bei Bedarf abrufen. Dafür werden keine Notizen an den Anbieter gesendet.
