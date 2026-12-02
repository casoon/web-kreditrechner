# Teststrategie (`TESTING.md`)

## 1. Unit-, Invarianten- & Referenztests (Vitest)

Ausführung: `pnpm test:unit`

- **`schedule.test.ts`**:
  - Prüft die finanzmathematischen Referenzwerte des fiktiven Demo-Projekts (Hauptdarlehen nach 90 & 180 Raten, KfW nach 66, 96 & 96+60 Raten bei 3,50 %, Gesamtrestschuld Mitte 2034, Monatszins bei 4,00 %).
  - Prüft Privatdarlehen (`summary_only`) ohne erfundene historische Zinsen.
  - Prüft Sonderfälle: Werte-Ableitung, 0 %-Zins, Schaltjahre (29.02.2024), tilgungsfreie Zeit, Bank-Restschuld-Override, unzureichende Rate & negative Tilgung, Zusammenführung ohne Schein-Tilgung.
- **`engine-modules.test.ts`**:
  - Prolongation & Vollablösung (`refinancing.ts`), Zinsrisiko-Matrix & Kipppunkt (`risk.ts`), non-destruktive Szenarien (`scenario.ts`), Liquidität & Break-even nach Steuern (`liquidity.ts`), alle Rückwärts-Solver (`solver.ts`), JSON/CSV/AES-GCM-Export (`export.ts`).

## 2. End-to-End- & Barrierefreiheitstests (Playwright + Axe)

Ausführung: `pnpm test:e2e`

- Durchläuft alle Hauptansichten (Übersicht + Stichtagsregler, Darlehen + Tilgungspläne, Anschlussfinanzierung, Szenarien + Zinsrisiko-Heatmap, Zielplanung + Liquidität, Import/Export + Dark Mode).
- Prüft WCAG 2.2 AA automatisch mittels `@axe-core/playwright` auf `/` und `/rechenweg/`.
