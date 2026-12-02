# Roadmap

## Umgesetzt (v0.1.0)

- Monorepo-Scaffold analog `web-solarrechner` (Astro 7, Svelte 5, Tailwind v4, Biome, TypeScript Strict, Vitest, Playwright).
- Deterministische `Decimal.js`-Berechnungsengine inkl. Ereignis-Pipeline, Bank-Override und Referenztests.
- Alle 5 Kernansichten (Übersicht + Stichtagsregler, Darlehen + Tilgungspläne, Anschlussfinanzierung, Szenarien + Zinsrisiko/Heatmap, Zielplanung + Liquidität).
- Lokale IndexedDB-Speicherung, JSON/CSV-Export, optional AES-256-GCM verschlüsseltes Backup, Light/Dark Mode, WCAG 2.2 AA Tests.

## Mögliche nächste Ausbaustufen

- **v0.2.0**: Mehrsprachigkeit (DE/EN i18n-Schlüssel), direkte PDF-Erzeugung über `@casoon/lightweight-pdf` ohne Browser-Druckdialog.
- **v0.3.0**: Interaktive Drag-and-Drop-Sondertilgungsplanung direkt auf der Finanzierungszeitachse, erweiterte Einmaleinnahmen-Verwaltung in der Liquiditätsansicht.
- **v0.4.0**: Optionale Web-Worker-Auslagerung für sehr große Monte-Carlo-Zinssimulationen.
