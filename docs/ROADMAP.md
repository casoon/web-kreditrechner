# Roadmap

## Umgesetzt (unveröffentlicht, Stand 0.1.0)

- Monorepo-Scaffold analog `web-solarrechner` (Astro 7, Svelte 5, Tailwind v4, Biome, TypeScript Strict, Vitest, Playwright).
- Deterministische `Decimal.js`-Berechnungsengine inkl. Ereignis-Pipeline, Bank-Override und Referenztests.
- Alle 5 Kernansichten (Übersicht + Stichtagsregler, Darlehen + Tilgungspläne, Anschlussfinanzierung, Szenarien + Zinsrisiko/Heatmap, Zielplanung + Liquidität).
- Was wäre wenn: Sondertilgungen und Ratenpausen unter drei Anschlusszinsen, als Szenario speicherbar.
- Kauf oder Leasing: Vergleichsrechner Barkauf, Finanzierung (auch Ballon), Kilometer- und Restwertleasing, inkl. gewerblicher Steuer.
- KfW-Programmvorlagen mit quellenbelegten Sollzinsen, auch rückwirkend aus archivierten Fassungen des Konditionenanzeigers.
- Lokale IndexedDB-Speicherung, JSON/CSV-Export, PDF-Bericht über `@casoon/lightweight-pdf` (WASM, im Browser), optional AES-256-GCM verschlüsseltes Backup, Light/Dark Mode, WCAG 2.2 AA Tests.

## Mögliche nächste Ausbaustufen

- **v0.2.0**: Mehrsprachigkeit (DE/EN i18n-Schlüssel).
- **v0.3.0**: Interaktive Drag-and-Drop-Sondertilgungsplanung direkt auf der Finanzierungszeitachse (rechnerisch bereits über „Was wäre wenn“ abgedeckt), erweiterte Einmaleinnahmen-Verwaltung in der Liquiditätsansicht.
- **v0.4.0**: Optionale Web-Worker-Auslagerung für sehr große Monte-Carlo-Zinssimulationen.
