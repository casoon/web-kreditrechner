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
