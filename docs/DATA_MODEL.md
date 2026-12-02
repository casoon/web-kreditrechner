# Datenmodell

Das gesamte Datenmodell ist in `apps/web/src/lib/credit/types.ts` über strenge **Zod-Schemas** (`SCHEMA_VERSION = 1`) definiert.

## Kernentitäten

- **`FinancingProject`**: Übergeordnete Projektdaten (Name, Kategorie, optional Kaufpreis, Immobilienwert, Beleihungswert, Eigenkapital, Budget, Ziel-Entschuldung), `loans: Loan[]`, `liquidity: LiquidityProfile`, `scenarios: Scenario[]`, optional `acquisition: AcquisitionComparison`.
- **`Loan`**: Alle allgemeinen und erweiterten Kreditdaten, Kreditart (`annuity`, `constant_repayment`, `bullet`, `kfw`, `private`, `installment`, `variable`, `balloon`, `custom`), bei `balloon` mit `termMonths` und `balloonPayment` (Schlussrate), `historicalScheduleMode` (`full` vs. `summary_only` für bereits getilgte Altdarlehen ohne historischen Plan), optionaler `bankSnapshot`, chronologische `events: FinancingEvent[]`, `provenance` (Datenqualität pro Feld) und optional `kfwTemplate` (zuletzt übernommene KfW-Programmvorlage: Programm, Variante, Datum der Zusage, Stand der Programmdaten, Beginn und Quelle des übernommenen Zinssatzes).
- **`FinancingEvent`**: Typisiertes zeitbasiertes Ereignis mit Datum und Status (`confirmed | planned | simulated`), z. B. `special_repayment`, `rate_change`, `interest_change`, `prolongation`, `refinancing`, `partial_redemption`, `loan_consolidation`, `full_repayment`.
- **`AcquisitionComparison`**: Eingaben des Vergleichsrechners Kauf/Finanzierung/Leasing: Fahrzeug (Listen- und Kaufpreis, Übernahme, Laufzeit, Fahrleistung), `valueModel` (`simple` oder `points`), `tax` (`private` | `business` mit USt, Grenzsteuersatz, AfA-Dauer), Varianten `cash`, `financed` (inkl. Schlussrate und Rückkaufgarantie), `lease` (`mileage` | `residual_value`, Rückgabe oder Kaufoption) und `costs: AcquisitionCostItem[]` mit `appliesTo` je Variante. Wirkt nicht auf Übersicht oder Liquidität.
- **`Scenario`**: Non-destruktives Overlay (`loanOverrides`, `liquidityOverride`) auf ein Basisprojekt.
- **`ExportBundle`**: Versionierter JSON-Container (`schemaVersion: 1`) für vollständigen Export/Import (unverschlüsselt oder als `web-kreditrechner-encrypted-v1` AES-GCM-Wrapper).

## KfW-Programmvorlagen

Statische Daten in `apps/web/src/lib/credit/kfw-programmes.json`, geprüft über `KfwCatalogSchema` (`kfw.ts`). `loadKfwCatalog()` lädt die Datei als eigenen Chunk erst, wenn der Editor ein KfW-Darlehen zeigt. Es gibt keine Abfrage zur Laufzeit; neue Konditionen kommen mit einem neuen Stand der Datei.

- **`stand`**, **`notice`**: Abrufdatum der Daten und Hinweis für die Oberfläche.
- **`sources[]`**: `id`, `title`, `publisher`, `url`, `stand`, `kind`. `official` = Seiten und PDFs von KfW bzw. BMWSB, `archived_official` = Fassung des KfW-Konditionenanzeigers im Internet Archive (ID `A<Zeitstempel>`). Zinsportale und andere Drittquellen werden nicht aufgenommen.
- **`programmes[]`**: `id`, `number`, `name`, `status` (`active` | `discontinued`), optional `availableFrom`/`availableUntil`, `purpose`, optional `maxAmount` (nur bei Höchstbetrag je Vorhaben) mit `maxAmountNote`, `paymentInterval`, `graceNote`, `specialRepayment` (`freeDuringFixedRate`, `note`), `variants[]` und `sourceRefs`.
- **`variants[]`**: ID nach dem Schema des Konditionenanzeigers Laufzeit/tilgungsfreie Jahre/Zinsbindung (`25-3-10`, mit Zusatz wie `-eh55`), Spannen für Laufzeit und Anlaufjahre, `fixedRateYears` oder `null` für die gesamte Laufzeit, Vorgabewerte. Endfällige Varianten (`10/10/10`) sind nicht enthalten.
- **`rates[]`**: Sollzins (und Effektivzins) je `programmeId`/`variantId` mit `validFrom` („gültig ab“ laut Anzeiger) und `validTo` (letzter Archivstand, in dem der Satz zu sehen war, mindestens der Starttag, höchstens der Tag vor der nächsten Änderung). `sourceRef` nennt die erste Fassung, die den Satz zeigt. Zwischen belegten Zeiträumen wird nicht interpoliert.

`resolveKfwRate(catalog, programm, variante, datum)` liefert einen belegten Satz (`basis: 'sourced'`) oder, für ein Datum nach `stand`, den zuletzt veröffentlichten Satz als Annahme (`basis: 'current'`); in Archivlücken `null`.

`applyKfwTemplate(catalog, loan, auswahl)` übernimmt eine Vorlage. Ein belegter Sollzins und das daraus berechnete Zinsbindungsende und die Rate werden als `derived` markiert; Datum der Zusage, Laufzeit, Anlaufzeit, Zahlungstermine, Sondertilgungsrecht und ein angenommener Satz als `planned`. Felder mit Herkunft `confirmed` bleiben unverändert. Die Anlaufzeit zählt ab der ersten Zahlung; ist diese bestätigt, verkürzt sich die tilgungsfreie Zeit entsprechend. Ohne Satz bleibt der bisherige Sollzins stehen. `loan.kfwTemplate` hält fest, welche Vorlage mit welchem Stand übernommen wurde.
