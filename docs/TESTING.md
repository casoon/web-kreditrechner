# Teststrategie (`TESTING.md`)

## 1. Unit-, Invarianten- & Referenztests (Vitest)

Ausführung: `pnpm test:unit`

- **`schedule.test.ts`**:
  - Prüft das Eigenheim-Demo gegen den Finanzierungsreport vom 02.12.2026: bestätigte Banksalden (Hauptdarlehen 31.12.2024, KfW 30.06.2026), Restschulden 11/2026, 10/2027 und 12/2032 (KfW ab 11/2027 mit 3,50 %), Gesamtrestschuld heute und Anfang 2033, Monatszins bei 4,00 %.
  - Prüft Privatdarlehen (`summary_only`) ohne erfundene historische Zinsen.
  - Prüft Sonderfälle: Werte-Ableitung, 0 %-Zins, Schaltjahre (29.02.2024), tilgungsfreie Zeit, Bank-Restschuld-Override, unzureichende Rate & negative Tilgung, Zusammenführung ohne Schein-Tilgung.
- **`engine-modules.test.ts`**:
  - Prolongation & Vollablösung (`refinancing.ts`), Zinsrisiko-Matrix & Kipppunkt (`risk.ts`), non-destruktive Szenarien (`scenario.ts`), Liquidität & Break-even nach Steuern (`liquidity.ts`), alle Rückwärts-Solver (`solver.ts`), JSON/CSV/AES-GCM-Export (`export.ts`).
- **`kfw.test.ts`**:
  - Prüft `kfw-programmes.json` gegen das Schema und die Quellenregeln, `resolveKfwRate` (belegt, angenommen, Archivlücke) und `applyKfwTemplate` (Herkunft, bestätigte Felder, Anlaufzeit).
- **`acquisition.test.ts`**:
  - Ballonfinanzierung, Wertverlust, Kilometer- und Restwertleasing, Vergleich mit Zinseffekt, gewerbliche Steuerlogik, Finanzierung im Vergleich, Startwerte.
- **`whatif.test.ts`**:
  - Anschlusszins, Sondertilgung, Rate aussetzen, Sondertilgungsrecht und Übernahme als Szenario.
- **`report.test.ts`**:
  - Rendert den PDF-Bericht aller Demo-Projekte mit `@casoon/lightweight-pdf` in Node und verlangt null Layout-Warnungen; prüft die Jahresaggregation der Zeitachse.

## 2. End-to-End- & Barrierefreiheitstests (Playwright + Axe)

Ausführung: `pnpm test:e2e`

- Durchläuft alle Hauptansichten (Übersicht + Stichtagsregler, Darlehen + Tilgungspläne, Anschlussfinanzierung, Was wäre wenn, Kauf oder Leasing, Szenarien + Zinsrisiko-Heatmap, Zielplanung + Liquidität, Import/Export inkl. PDF-Download + Dark Mode).
- Prüft WCAG 2.2 AA automatisch mittels `@axe-core/playwright` auf `/` (Übersicht, Darlehen mit KfW-Editor, Kauf oder Leasing gewerblich, Was wäre wenn) und `/rechenweg/`.

## 3. Post-Build-Audit

Teil von `pnpm build`: `@casoon/astro-post-audit` prüft SEO, Links, Barrierefreiheit und HTML des statischen Builds; Fehler brechen den Build ab.
