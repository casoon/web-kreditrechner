# Finanzierungsstudio (`web-kreditrechner`)

Live: [kreditrechner.casoon.de](https://kreditrechner.casoon.de)

Interaktiver, vollständig lokaler Kredit- und Anschlussfinanzierungssimulator auf Basis von **Astro**, **Svelte 5**, **Tailwind CSS v4**, **TypeScript (Strict Mode)**, **Decimal.js** und **Zod**.

## Funktionen

- **Finanzierungsprojekte & Kreditverwaltung**: Beliebig viele Projekte mit parallelen Darlehen (Annuitäten-, Tilgungs-, KfW-, Privat-, Raten-, endfällige, variable und individuelle Darlehen).
- **Deterministische Finanzengine**: Periodengenaue Berechnung mit `Decimal.js`, dokumentierter Cent-Rundung, Bank-Restschuld-Override, chronologischer Ereignis-Pipeline und automatischer Ableitung fehlender Werte.
- **Dashboard & Globaler Stichtagsregler**: Interaktive Zeitachse (z. B. 2018–2056) mit sofortiger Aktualisierung aller Kennzahlen, Kurven und Kreditstatus.
- **Anschlussfinanzierungssimulator**: 10 Anschlussarten (Prolongation, Umschuldung, Teil-/Vollablösung, Zusammenführung, Forward-Darlehen, variabel u. a.) und 6 Berechnungsmodi.
- **Szenarien & Zinsrisiko**: Non-destruktive Szenarien, Zinsmatrix (0–10 %), Kipppunkt-Rechner und Zinsrisiko-Heatmap.
- **Zielplanung & Liquidität**: Rückwärtsrechner (Kapitalbedarf für Zinsgrenze, Zielrate, Sparrate, max. Anschlusszins) sowie Liquiditäts- & Anlagensimulator inkl. Abgeltungssteuer, Sparerpauschbetrag und Break-even.
- **Demo-Projekte**: Vier frei erfundene Beispielfinanzierungen (Eigenheim, vermietete Wohnung, Neuwagen, Heizungstausch mit PV) zum Ausprobieren.
- **Datenschutz**: 100 % lokal im Browser (IndexedDB), keine externen APIs, keine Tracking-Dienste, keine externen Schriftarten. Vollständiger JSON-Export (optional AES-256-GCM verschlüsselt) und CSV-Export.

## Entwicklung

```bash
pnpm install
pnpm dev          # Entwicklungsserver unter http://localhost:5176
pnpm verify       # Biome, TypeScript/Astro Check, Vitest Unit-/Referenztests, Build
pnpm test:e2e     # Playwright E2E- & WCAG 2.2 AA Barrierefreiheitstests
```

## Dokumentation

- [Architektur](docs/ARCHITECTURE.md)
- [Finanzmathematisches Modell](docs/FINANCIAL_MODEL.md)
- [Datenmodell](docs/DATA_MODEL.md)
- [Teststrategie](docs/TESTING.md)
- [Roadmap](docs/ROADMAP.md)

## Hinweis

Finanzierungsstudio ist ein Planungssimulator für die private Finanzplanung und ersetzt keine verbindliche Bankabrechnung oder individuelle Finanz- bzw. Steuerberatung.

## Veröffentlichung

Die statische App läuft als Cloudflare Worker mit Assets unter `kreditrechner.casoon.de`:

```bash
pnpm deploy:web
```

## Lizenz

MIT, siehe [LICENSE](LICENSE).
