# Datenmodell

Das gesamte Datenmodell ist in `apps/web/src/lib/credit/types.ts` über strenge **Zod-Schemas** (`SCHEMA_VERSION = 1`) definiert.

## Kernentitäten

- **`FinancingProject`**: Übergeordnete Projektdaten (Name, Kategorie, optional Kaufpreis, Immobilienwert, Beleihungswert, Eigenkapital, Budget, Ziel-Entschuldung), `loans: Loan[]`, `liquidity: LiquidityProfile`, `scenarios: Scenario[]`, optional `acquisition: AcquisitionComparison`.
- **`Loan`**: Alle allgemeinen und erweiterten Kreditdaten, Kreditart (`annuity`, `constant_repayment`, `bullet`, `kfw`, `private`, `installment`, `variable`, `balloon`, `custom`), bei `balloon` mit `termMonths` und `balloonPayment` (Schlussrate), `historicalScheduleMode` (`full` vs. `summary_only` für bereits getilgte Altdarlehen ohne historischen Plan), optionaler `bankSnapshot`, chronologische `events: FinancingEvent[]` und `provenance` (Datenqualität pro Feld).
- **`FinancingEvent`**: Typisiertes zeitbasiertes Ereignis mit Datum und Status (`confirmed | planned | simulated`), z. B. `special_repayment`, `rate_change`, `interest_change`, `prolongation`, `refinancing`, `partial_redemption`, `loan_consolidation`, `full_repayment`.
- **`AcquisitionComparison`**: Eingaben des Vergleichsrechners Kauf/Finanzierung/Leasing: Fahrzeug (Listen- und Kaufpreis, Übernahme, Laufzeit, Fahrleistung), `valueModel` (`simple` oder `points`), `tax` (`private` | `business` mit USt, Grenzsteuersatz, AfA-Dauer), Varianten `cash`, `financed` (inkl. Schlussrate und Rückkaufgarantie), `lease` (`mileage` | `residual_value`, Rückgabe oder Kaufoption) und `costs: AcquisitionCostItem[]` mit `appliesTo` je Variante. Wirkt nicht auf Übersicht oder Liquidität.
- **`Scenario`**: Non-destruktives Overlay (`loanOverrides`, `liquidityOverride`) auf ein Basisprojekt.
- **`ExportBundle`**: Versionierter JSON-Container (`schemaVersion: 1`) für vollständigen Export/Import (unverschlüsselt oder als `web-kreditrechner-encrypted-v1` AES-GCM-Wrapper).
