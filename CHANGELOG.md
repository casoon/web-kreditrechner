# Changelog

Alle wesentlichen Änderungen an web-kreditrechner werden hier dokumentiert.
Das Projekt folgt [Keep a Changelog 1.1](https://keepachangelog.com/de/1.1.0/)
und [Semantic Versioning](https://semver.org/lang/de/). Vor 1.0 kann sich der Funktionsumfang ändern.

## [Unreleased]

### Added

- **Projekt:** Erste Veröffentlichung des Finanzierungsstudios als statische Astro-App unter kreditrechner.casoon.de.

### Fixed

- **Sicherheit:** Die Content-Security-Policy kommt als Meta-Tag mit Hashes statt als Header; vorher blockierte sie die Hydration, und die App blieb im Deployment ohne Interaktion.
- **CI:** Der E2E-Server startet mit `astro preview`.
