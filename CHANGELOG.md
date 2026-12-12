# Changelog

Alle wesentlichen Änderungen an web-kreditrechner werden hier dokumentiert.
Das Projekt folgt [Keep a Changelog 1.1](https://keepachangelog.com/de/1.1.0/)
und [Semantic Versioning](https://semver.org/lang/de/). Vor 1.0 kann sich der Funktionsumfang ändern.

## [Unreleased]

### Added

- **Oberfläche:** Die Fußzeile verlinkt den Solarrechner (solarrechner.casoon.de) für Photovoltaik und Speicher.
- **Was wäre wenn:** Neue Ansicht: Sondertilgungen (einmalig oder jährlich) und eine geänderte oder ausgesetzte Rate unter drei Anschlusszinsen durchrechnen, mit Hinweis auf das Sondertilgungsrecht; als Szenario speicherbar. Rechenweg: [Rechenweg](https://kreditrechner.casoon.de/rechenweg/).
- **Darlehen:** KfW-Programmvorlagen (124, 300, 308, 297/298, 261, 159 sowie die eingestellten 153, 151, 152) füllen Laufzeit, Anlaufjahre, Zinsbindung und den Sollzins zum Datum der Zusage vor, auch rückwirkend aus archivierten Fassungen des KfW-Konditionenanzeigers. Details: [Datenmodell](https://github.com/casoon/web-kreditrechner/blob/main/docs/DATA_MODEL.md#kfw-programmvorlagen).
- **Darlehen:** Kreditart Ballonfinanzierung mit Laufzeit und Schlussrate. Die Monatsrate lässt genau die Schlussrate offen, die im letzten Monat fällig wird.
- **Kauf oder Leasing:** Neuer Vergleichsrechner für Barkauf, Finanzierung und Kilometer- bzw. Restwertleasing über denselben Zeitraum, mit Wertverlust (zwei Parameter oder Stützpunkte), sonstigen Kosten je Variante, Zinseffekt der Kapitalbindung, gewerblicher Steuer, Kipppunkten und Empfindlichkeit. Hat das Projekt genau einen Kredit, startet die Variante Finanzierung mit dessen Betrag, Zins, Laufzeit und Startdatum. Rechenweg: [Rechenweg](https://kreditrechner.casoon.de/rechenweg/).
- **Export:** Finanzierungsbericht als PDF zum Herunterladen, lokal im Browser erzeugt: Stand zum Stichtag, Restschuldverlauf, Ereignisse, Szenarien und jährliche Tilgungspläne.
- **Projekt:** Erste Veröffentlichung des Kreditrechners als statische Astro-App unter kreditrechner.casoon.de.
- **SEO:** `sitemap.xml`, `robots.txt`, `llms.txt`, `.well-known/security.txt` und `humans.txt` werden beim Build erzeugt; jede Seite hat Canonical, Open-Graph- und Twitter-Tags sowie JSON-LD (`WebSite`, `WebPage`, Breadcrumbs) mit Veröffentlichungs- und Änderungsdatum aus Git, die 404-Seite ist `noindex`.
- **SEO:** Ein Vorschaubild für geteilte Links zeigt die Restschuld des Demos „Hauskauf ab 2027“ und wird beim Build mit der Rechenengine erzeugt.
- **Seiten:** Rechenweg, Über und die 404-Seite haben eine Kopfzeile mit Navigation und eine Fußzeile mit Links zu Quellcode und Impressum.

### Changed

- **Demo:** Das Eigenheim-Demo rechnet mit den Daten aus dem Finanzierungsreport vom 02.12.2026: Hauptdarlehen mit Tilgung seit Dezember 2017, KfW 124 seit 2019, bestätigte Banksalden als Ausgangspunkt, Anschluss ab 2033. Neu ist das Demo „Hauskauf ab 2027“ mit Zinsen vom Dezember 2026.
- **Projekt:** Die App heißt jetzt „Kreditrechner“ statt „Finanzierungsstudio“; Exportdateien heißen `kreditrechner-*.json`. Gespeicherte Projekte bleiben erhalten.
- **Ladezeit:** Die Hauptschrift wird vorab geladen, und Dateien mit Inhalts-Hash unter `/_astro/` dürfen ein Jahr im Browser-Cache bleiben.
- **SEO:** Das JSON-LD der Startseite beschreibt den Rechner als kostenlose `WebApplication` (Finanzanwendung); die Breadcrumbs sind über `@id` mit ihrer Seite verknüpft, und Veröffentlichungs- und Änderungsdatum tragen die Uhrzeit des Commits statt Mitternacht.
- **Contributors:** Nach jedem Build prüft `@casoon/astro-post-audit` SEO, Links, Barrierefreiheit und HTML; Fehler brechen den Build ab.
- **Contributors:** `@casoon/astro-post-audit` 0.14 und `@casoon/astro-structured-data` 2.14; das Audit prüft zusätzlich Schriften, Cache-Regeln, JavaScript- und CSS-Umfang, DSGVO-Risiken und Sichtbarkeit für KI-Suche.

### Fixed

- **Barrierefreiheit:** Die Diagrammtitel der Übersicht sind Überschriften zweiter Ebene; die Gliederung springt nicht mehr von h1 auf h3.
- **Barrierefreiheit:** Die Leiste mit Projekt und Bereich ist auf jeder Bildschirmbreite der Kopfbereich (`banner`) der App; vorher fehlte er auf breiten Bildschirmen. Der Schrägstrich zwischen Projekt und Bereich ist für Screenreader ausgeblendet.
- **Barrierefreiheit:** Die Seitenleiste der App ist als Hauptnavigation ausgezeichnet, die Leiste mit Projekt und Bereich als eigene Region; Screenreader finden beide über die Landmarken.
- **Darlehen:** Die Überschrift „Abweichung zum Bankauszug“ hat jetzt ausreichenden Kontrast (WCAG 2.2 AA).
- **Demo:** Veraltete Demo-Projekte im Browserspeicher werden beim Laden durch die aktuelle Fassung ersetzt; eigene Projekte bleiben unverändert.
- **SEO:** Im JSON-LD zeigt der Herausgeber CASOON auf www.casoon.de statt auf den Kreditrechner, passend zu dessen Eintrag auf casoon.de; die Breadcrumbs nennen den kurzen Seitennamen ohne „— Kreditrechner“.
- **Sicherheit:** Das Skript für den gespeicherten Dunkelmodus liegt als Datei vor statt inline im `<head>`; inline lief es vor dem CSP-Meta-Tag und damit ungeschützt.
- **Sicherheit:** Die Content-Security-Policy kommt als Meta-Tag mit Hashes statt als Header; vorher blockierte sie die Hydration, und die App blieb im Deployment ohne Interaktion.
- **CI:** Der E2E-Server startet mit `astro preview`.
