[!a:center] # Weiterentwicklung zum Wiki

#### Erstellen einer internen API zur Steuerung für Plugins und KI

> [!info]+ Grundsätze
> - [x] Eine Implementierung: UI und API nutzen dieselben Domänenfunktionen
> - [x] Stabile IDs für Ordner und Notizen; Pfade nur als Anzeige und Eingabe, werden bei Verschieben oder Umbenennen aufgelöst
> - [x] Jede Funktion gibt ein Ergebnis oder einen typisierten Fehler zurück (z. B. Konflikt, nicht gefunden, Namenskollision)
> - [x] Alle Parameter mit Typ, Pflicht-Kennzeichen und Beschreibung (Grundlage für JSON-Schema der KI-Werkzeuge)
> - [x] Gleiche Anmeldung wie die Oberfläche, zusätzlich Berechtigungen je Plugin und KI: lesen, schreiben, löschen (für den Anfang)

> [!tip]+ Lesen (ohne Seiteneffekte)
> - [x] Verzeichnisbaum abfragen
> - [x] Notiz lesen (Inhalt, Metadaten, Version)
> - [x] Ordner und Notizen auflisten (inkl. Sortierung)
> - [x] Volltextsuche (Dateiname, Metadaten, Inhalt)
> - [ ] Backlinks abfragen
> - [ ] Bildverwendung abfragen
> - [ ] Vorlagen auflisten
> - [x] Papierkorb-Inhalt auflisten

> [!tip]+ Schreiben (mit Versionsprüfung)
> - [ ] Ordner erstellen (Name, Titel, Symbol, Infotext, Position in der Geschwisterliste)
> - [ ] Ordner bearbeiten (Name, Symbol, Infotext, Titel)
> - [x] Ordner verschieben (Ziel-Ordner)
> - [ ] Ordnerposition ändern (vor/nach Geschwister oder Index)
> - [ ] Ordner kopieren (Ziel-Ordner)
> - [x] Ordner in den Papierkorb verschieben
> - [x] Notiz erstellen (Dateiname, Titel, Symbol, Infotext, Position)
> - [x] Notiz bearbeiten (Inhalt, erwartete Version)
> - [ ] Notizmetadaten bearbeiten (Dateiname, Titel, Symbol, Infotext)
> - [x] Notiz verschieben (Ziel-Ordner)
> - [ ] Notiz kopieren (Ziel-Ordner, Position)
> - [ ] Notiz-Position ändern (vor/nach Geschwister oder Index)
> - [x] Notiz in den Papierkorb verschieben
> - [ ] Notiz aus Vorlage erstellen (Platzhalter ersetzen)
> - [ ] Vorlage erstellen, bearbeiten (Metadaten), in den Papierkorb verschieben
> - [ ] Export (Typ: HTML, ZIP, vereinfacht)

> [!warning]+ Nur mit ausdrücklicher Bestätigung des Nutzers
> - [x] Notiz oder Ordner endgültig löschen
> - [ ] Papierkorb wiederherstellen (Eintrag mit Namenskonflikt: Fehler, kein Überschreiben)
> - [ ] Papierkorb einzeln oder komplett leeren (nicht rückgängig)
> - [ ] Markierungen ersetzen (größere Textbereiche)
> - [ ] Versionshistorie zurücksetzen

> [!tip]+ Änderungen durch KI
> - [x] Jede Änderung durch KI wird protokolliert (Zeitpunkt, Aktion, betroffene IDs)
> - [ ] Änderungen durch KI sind rückgängig machbar
> - [ ] Vorschau für Mehrfachänderungen (Trockenlauf)

> [!tip]+ Nur für Plugins: UI-Befehle
> - [ ] Datei öffnen, im Lesemodus öffnen
> - [ ] Verzeichnis im Lesemodus öffnen
> - [ ] Anzeige umschalten (Sortiert / Unsortiert)
> - [ ] Ansicht umstellen (Vollbild, Werkzeuge, Breite Anzeige, Rohtext)
> - [ ] Menü lösen / fixieren
> - [ ] Werkzeugleiste ein- / ausschalten
> - [ ] Aussehen und Verhalten einstellen (Sprache, Layout, Bedienung)
> - [ ] Editor-Einstellungen (Parametername, Wert)
> - [ ] Editor: Text suchen und markieren, Markierung aufheben, kopieren, ausschneiden, löschen, formatieren (Schrift, Callouts usw.), Texte ergänzen, Absätze formatieren
> - [ ] Datei schließen

> [!info]+ Events
> - [x] Events nur nach abgeschlossenen Zustandsänderungen (nach dem Speichern), nicht bei Lesezugriffen
> - [x] Festes Payload je Event (IDs, Art der Änderung, Auslöser: Nutzer, Plugin oder KI)
> - [x] Plugins registrieren und deregistrieren sich
> - [ ] Abmeldung beim Entladen des Plugins (kein Entlade-Mechanismus vorhanden)
> - [x] Plugins dürfen Vorgänge abbrechen: Vor-Ereignis mit Abbruchmöglichkeit, Nach-Ereignis nur informativ
