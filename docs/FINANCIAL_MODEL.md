# Finanzmathematisches Modell

## Präzision & Rundung

- Alle internen Rechnungen verwenden `Decimal.js` (28 Stellen Präzision).
- Periodische Zins-, Tilgungs- und Restschuldbeträge werden auf ganze Cent gerundet (`ROUND_HALF_UP`, optional `ROUND_HALF_EVEN` konfigurierbar).

## Zinsberechnungskonventionen

- **Standard (`monthly_12`)**: Periodenzins = `Anfangsrestschuld × Nominaler Sollzins / 12`.
- **Optional (`thirty_360`)**: Deutsche kaufmännische Zinsmethode (30/360).
- **Optional (`act_360`)**: Tatsächliche Kalendertage des jeweiligen Monats (inkl. Schaltjahre) geteilt durch 360.
- Der effektive Jahreszins dient nur als Informationsfeld und wird niemals als nominaler Berechnungszins verwendet.

## Sonderfälle

- **Verzögerter Tilgungsbeginn / tilgungsfreie Anlaufzeit**: Während `gracePeriodMonths` wird reguläre Tilgung auf `0` gesetzt; Zinsen werden je nach Einstellung bezahlt oder kapitalisiert.
- **0 %-Darlehen**: Korrekte reine Tilgung ohne Division durch Null; abweichende Schlussrate verhindert negative Restschulden.
- **Nicht ausreichende Raten**: Warnung wird gesetzt; negative Tilgung nur bei explizitem `allowNegativeAmortization: true`.
- **Zusammenführung / Umschuldung**: Wird über `loan_consolidation` als struktureller Übertrag modelliert, nicht als Tilgung oder Vermögensbildung.
- **Bank-Restschuld-Override**: Ab `bankSnapshot.date` ersetzt der bestätigte Banksaldo die modellierte Restschuld; die Differenz wird dokumentiert.
- **Abgeleitete Werte**: `Sollzins = (Monatsrate × 12 / Darlehensbetrag) − anfängliche Tilgung` (sowie analoge Umstellungen) werden automatisch berechnet und als `derived` markiert.
- **Ballonfinanzierung (`balloon`)**: Rate = `(P·q^n − B)·r / (q^n − 1)` mit `q = 1 + r`, `r = Sollzins / 12`, `B = balloonPayment`. Im Monat `termMonths` wird die gesamte verbleibende Restschuld (≈ Rate + Schlussrate) fällig.

## Vergleich Kauf / Finanzierung / Leasing (`acquisition.ts`)

Reiner Vergleichsrechner: `project.acquisition` speichert nur die Eingaben, Darlehen, Übersicht und Liquidität des Projekts bleiben unberührt.

- **Zeitraum**: `horizonMonths` (= Leasinglaufzeit) für alle Varianten. Monat `0` ist die Übernahme, Kredit- und Leasingraten fallen in den Monaten `1 … H` an.
- **Zahlungsstrom je Variante**: `c(t) = Bruttozahlung(t) − Vorsteuer(t) − Steuersatz × Betriebsausgaben(t)`. Am Ende zusätzlich `− Marktwert + USt auf Verkauf + Steuer auf Veräußerungsgewinn + Restschuld`.
- **Gesamtkosten** (Entscheidungsgröße): `Σ c(t) × (1 + m/12)^(H − t)` mit Kalkulationszins `m` (Standard: `savingsInterestRate × (1 − capitalGainsTaxRate)`). Ausgewiesen werden zusätzlich die nominalen Kosten und die Differenz als Zinseffekt.
- **Wertverlust**: `simple` = `Listenpreis × (1 − firstYearLossPct)^(min(t,12)/12) × (1 − annualLossPct)^(max(0,t−12)/12)`; `points` = lineare Interpolation zwischen `(0, 100 %)` und den Stützpunkten (Prozent vom Listenpreis), nach dem letzten Stützpunkt konstant mit Warnung. Bei Übernahme gilt der Kaufpreis.
- **Kilometerleasing**: `Δ = (annualKm − contractedAnnualKm) × H / 12`; jenseits von `toleranceKm` Nachzahlung `(Δ − Freigrenze) × excessKmRate` bzw. Erstattung `(|Δ| − Freigrenze) × shortfallKmRate`.
- **Restwertleasing**: `residualValue − Marktwert`; positiv wird nachgezahlt, negativ mit `surplusSharePct` erstattet. Mit Kaufoption entfällt die Abrechnung; der Kaufpreis wird gezahlt und das Fahrzeug bleibt im Vermögen.
- **3-Wege-Finanzierung**: `guaranteedBuyback` setzt den Endwert auf `max(Marktwert, Schlussrate)`.
- **Gewerblich**: Vorsteuer auf alle Posten mit Umsatzsteuer; AfA linear über `depreciationMonths` auf den Nettokaufpreis; Zinsen, Gebühren, Leasingraten, Abrechnung und Kosten netto als Betriebsausgaben; Sonderzahlung optional über die Laufzeit verteilt. Steuerwirkung im Monat der Zahlung (Vereinfachung). Privatnutzung (1-%-/0,25-%-Regel) ist variantenunabhängig und nicht modelliert.
- **Kipppunkte**: Bisektion über einen Faktor auf die Wertkurve (0–300 %) bzw. über die Jahresfahrleistung (0–200.000 km); Empfindlichkeit für Fahrzeugwert ±10 % und ±20 %.

## Was wäre wenn (`whatif.ts`)

- Je Anschlusszins zwei Läufe von `calculateLoanSchedule` für ein Darlehen: unverändert und mit den Änderungen als simulierte Ereignisse (`special_repayment`, `rate_change`). Das Darlehen selbst bleibt unverändert.
- Anschlusszins: ersetzt `newNominalRate` aller simulierten Ereignisse nach dem Stichtag. Endet `fixedRateEndDate` nach dem Stichtag ohne zinssetzendes Ereignis ab diesem Datum, entsteht ein `interest_change` am Folgetag.
- Jährliche Sondertilgung jeweils zum 31.12.; Ratenänderung mit `rate_change` zu Beginn und Rückkehr zur dann geltenden Rate nach Ablauf.
- Rate unter den Monatszinsen: Tilgungsaussetzung (Zinsen gelten als gezahlt, keine negative Tilgung).
- Sondertilgungsrecht: Summe je Kalenderjahr vor Zinsbindungsende (einschließlich eingetragener Sondertilgungen) gegen `maxAnnualAmount` bzw. `maxAnnualPercent × principal`, der kleinere Wert. Ohne Recht wird jede Sondertilgung vor Zinsbindungsende gemeldet. Vorfälligkeitsentschädigung wird nicht berechnet.
- `buildWhatIfScenario` erzeugt ein Szenario mit `replaceSimulatedEvents`, das im Szenarienvergleich identisch rechnet.
