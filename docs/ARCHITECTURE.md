# Architektur (`web-kreditrechner`)

## Schichtenmodell

1. **Finanzmathematische Engine (`apps/web/src/lib/credit/`)**: Reine, seiteneffektfreie TypeScript-Module auf Basis von `Decimal.js` und `Zod`. Vollständig unabhängig von Astro, Svelte und Browser-APIs — direkt testbar in Node/Vitest und wiederverwendbar in anderen Anwendungen.
2. **Lokale Persistenz (`apps/web/src/lib/storage/db.ts`)**: Browserseitiger IndexedDB-Adapter (`finanzierungsstudio_db`) für Projekte, Szenarien und Einstellungen. Validierung beim Lesen und Schreiben über Zod-Schemas.
3. **Präsentationsschicht (`apps/web/src/components/` & `src/pages/`)**: Statische Astro-Seiten (`output: 'static'`) mit einer interaktiven Svelte-5-App-Shell (`FinanzierungsStudioApp.svelte`) und klar abgegrenzten View-Modulen (`OverviewView`, `LoansView`, `RefinancingView`, `ScenariosRiskView`, `GoalLiquidityView`, `DataSettingsView`).

## Sicherheit & Datenschutz

- Strenge Content-Security-Policy in `apps/web/public/_headers` (kein externes Laden von Skripten, Fonts oder Assets).
- Optionale lokale Backup-Verschlüsselung über die native Web Crypto API (`PBKDF2` mit 250.000 Iterationen + `AES-256-GCM`).
