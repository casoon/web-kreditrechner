import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { assetValueAt, compareAcquisition, createDefaultAcquisition } from './acquisition.ts';
import { calculateLoanSchedule } from './schedule.ts';
import {
  type AcquisitionComparison,
  AcquisitionComparisonSchema,
  LiquidityProfileSchema,
  LoanSchema,
} from './types.ts';

const profile = LiquidityProfileSchema.parse({ inflationRate: 0 });

/** Neutraler Grundfall: privat, kein Zinseffekt, keine Nebenkosten, Leasing ohne Abrechnung. */
function baseComparison(
  overrides: Partial<z.input<typeof AcquisitionComparisonSchema>> = {}
): AcquisitionComparison {
  return AcquisitionComparisonSchema.parse({
    startDate: '2027-01-31',
    horizonMonths: 36,
    listPrice: 30000,
    purchasePrice: 30000,
    annualKm: 15000,
    opportunityRate: 0,
    valueModel: { mode: 'points', points: [{ month: 36, valuePct: 0.6 }] },
    financed: { enabled: false },
    lease: {
      monthlyRate: 300,
      downPayment: 1200,
      contractedAnnualKm: 15000,
      expectedReturnDamages: 0,
    },
    ...overrides,
  });
}

function variant(result: ReturnType<typeof compareAcquisition>, kind: string) {
  const v = result.variants.find((x) => x.kind === kind);
  if (!v) throw new Error(`Variante ${kind} fehlt`);
  return v;
}

describe('Ballonfinanzierung (Schlussrate)', () => {
  const loan = LoanSchema.parse({
    id: 'balloon',
    name: 'Ballon',
    type: 'balloon',
    principal: 30000,
    nominalRate: 0.06,
    termMonths: 36,
    balloonPayment: 12000,
    firstPaymentDate: '2027-02-28',
  });
  const result = calculateLoanSchedule(loan);

  it('leitet die Rate aus (P·q^n − B)·r / (q^n − 1) ab', () => {
    // Handrechnung: 30.000 €, 6 % p. a., 36 Monate, Schlussrate 12.000 € → 607,59 €
    expect(result.periods[0]?.totalPayment).toBeCloseTo(607.59, 2);
  });

  it('zahlt im letzten Monat Rate plus Schlussrate und endet bei 0', () => {
    expect(result.periods).toHaveLength(36);
    const last = result.periods[35];
    expect(last?.openingBalance).toBeCloseTo(12545.05, 2);
    expect(last?.totalPayment).toBeCloseTo(12607.78, 2);
    expect(last?.closingBalance).toBe(0);
    expect(result.isFullyPaidOff).toBe(true);
  });
});

describe('Wertverlust', () => {
  it('rechnet die Zwei-Parameter-Kurve auf den Listenpreis', () => {
    const comp = baseComparison({
      listPrice: 40000,
      valueModel: { mode: 'simple', firstYearLossPct: 0.25, annualLossPct: 0.1, points: [] },
    });
    expect(assetValueAt(comp, 0).value).toBe(30000); // Kaufpreis bei Übernahme
    expect(assetValueAt(comp, 12).value).toBe(30000); // 40.000 × 0,75
    expect(assetValueAt(comp, 36).value).toBe(24300); // 40.000 × 0,75 × 0,9²
  });

  it('interpoliert Stützpunkte linear und meldet fehlende Stützpunkte am Ende', () => {
    const comp = baseComparison({
      listPrice: 40000,
      valueModel: {
        mode: 'points',
        firstYearLossPct: 0.24,
        annualLossPct: 0.12,
        points: [
          { month: 12, valuePct: 0.8 },
          { month: 36, valuePct: 0.56 },
        ],
      },
    });
    expect(assetValueAt(comp, 6).value).toBe(36000); // Mitte zwischen 100 % und 80 %
    expect(assetValueAt(comp, 24).value).toBe(27200); // Mitte zwischen 80 % und 56 %
    expect(assetValueAt(comp, 48)).toEqual({ value: 22400, extrapolated: true });
  });
});

describe('Kilometerleasing', () => {
  it('berechnet Mehrkilometer oberhalb der Freigrenze', () => {
    // 3 Jahre × 5.000 km zu viel = 15.000 km, minus 2.500 km Freigrenze = 12.500 km × 0,08 €
    const res = compareAcquisition(baseComparison({ annualKm: 20000 }), profile);
    const lease = variant(res, 'lease');
    expect(lease.leaseSettlement?.excessKm).toBe(12500);
    expect(lease.leaseSettlement?.kmAmount).toBe(1000);
    expect(lease.totalCost).toBe(1200 + 36 * 300 + 1000);
  });

  it('erstattet Minderkilometer oberhalb der Freigrenze', () => {
    const res = compareAcquisition(baseComparison({ annualKm: 10000 }), profile);
    const lease = variant(res, 'lease');
    expect(lease.leaseSettlement?.shortfallKm).toBe(12500);
    expect(lease.leaseSettlement?.kmAmount).toBe(-500);
  });

  it('rechnet innerhalb der Freigrenze nichts ab', () => {
    const res = compareAcquisition(baseComparison({ annualKm: 15500 }), profile);
    expect(variant(res, 'lease').leaseSettlement?.kmAmount).toBe(0);
  });
});

describe('Restwertleasing', () => {
  const lease = {
    kind: 'residual_value' as const,
    monthlyRate: 300,
    residualValue: 20000,
    surplusSharePct: 0.75,
  };

  it('fordert die Differenz nach, wenn der Marktwert unter dem Restwert liegt', () => {
    const comp = baseComparison({
      listPrice: 40000,
      valueModel: {
        mode: 'points',
        firstYearLossPct: 0,
        annualLossPct: 0,
        points: [{ month: 36, valuePct: 0.45 }],
      },
    });
    comp.lease = { ...comp.lease, ...lease };
    const res = compareAcquisition(comp, profile);
    expect(variant(res, 'lease').leaseSettlement?.residualDifference).toBe(2000);
  });

  it('erstattet 75 % des Mehrerlöses', () => {
    const comp = baseComparison({
      listPrice: 40000,
      valueModel: {
        mode: 'points',
        firstYearLossPct: 0,
        annualLossPct: 0,
        points: [{ month: 36, valuePct: 0.55 }],
      },
    });
    comp.lease = { ...comp.lease, ...lease };
    const res = compareAcquisition(comp, profile);
    expect(variant(res, 'lease').leaseSettlement?.residualDifference).toBe(-1500);
  });
});

describe('Vergleich und Zinseffekt', () => {
  it('kommt im konstruierten Gleichstand für Kauf und Leasing auf dieselben Kosten', () => {
    // Barkauf: 30.000 € − 18.000 € Restwert; Leasing: 1.200 € + 36 × 300 €
    const res = compareAcquisition(baseComparison(), profile);
    expect(variant(res, 'cash').totalCost).toBe(12000);
    expect(variant(res, 'lease').totalCost).toBe(12000);
  });

  it('findet im Gleichstand den Break-even-Restwert beim angesetzten Marktwert', () => {
    const res = compareAcquisition(baseComparison(), profile);
    const be = res.breakEvenEndValue.find((b) => b.kind === 'cash');
    expect(be?.endValue).not.toBeNull();
    expect(Math.abs((be?.endValue ?? 0) - 18000)).toBeLessThanOrEqual(5);
  });

  it('findet den Break-even der Fahrleistung innerhalb der Freigrenze', () => {
    const res = compareAcquisition(baseComparison(), profile);
    const km = res.breakEvenAnnualKm.find((b) => b.kind === 'cash')?.annualKm;
    expect(km).not.toBeNull();
    expect(km ?? 0).toBeGreaterThanOrEqual(14100);
    expect(km ?? 0).toBeLessThanOrEqual(15900);
  });

  it('zinst gebundenes Kapital mit dem Kalkulationszins auf', () => {
    const res = compareAcquisition(baseComparison({ opportunityRate: 0.06 }), profile);
    const cash = variant(res, 'cash');
    // 30.000 € × 1,005^36 − 18.000 €
    expect(cash.totalCost).toBeCloseTo(17900.42, 2);
    expect(cash.nominalNetCost).toBe(12000);
    expect(cash.opportunityCost).toBeCloseTo(5900.42, 2);
  });

  it('ordnet Kosten nur den angehakten Varianten zu', () => {
    const comp = baseComparison({
      costs: [
        {
          id: 'vk',
          label: 'Vollkasko',
          amount: 100,
          interval: 'monthly',
          month: 0,
          indexed: false,
          vatApplicable: false,
          appliesTo: ['lease'],
        },
      ],
    });
    const res = compareAcquisition(comp, profile);
    expect(variant(res, 'cash').runningCosts).toBe(0);
    expect(variant(res, 'lease').runningCosts).toBe(3600);
  });
});

describe('Gewerbliche Steuerlogik', () => {
  it('berücksichtigt Vorsteuer, AfA und Umsatzsteuer auf den Verkauf', () => {
    // 47.600 € brutto = 40.000 € netto. AfA 72 Monate → nach 36 Monaten Buchwert 20.000 €.
    // Marktwert 23.800 € brutto = 20.000 € netto → kein Veräußerungsgewinn.
    // Kosten: 47.600 − 7.600 Vorsteuer − 40 % × 20.000 AfA − 20.000 Nettoerlös = 12.000 €
    const comp = baseComparison({
      listPrice: 47600,
      purchasePrice: 47600,
      valueModel: {
        mode: 'points',
        firstYearLossPct: 0,
        annualLossPct: 0,
        points: [{ month: 36, valuePct: 0.5 }],
      },
      tax: {
        mode: 'business',
        vatDeductible: true,
        vatRate: 0.19,
        incomeTaxRate: 0.4,
        depreciationMonths: 72,
        spreadLeaseDownPayment: true,
      },
    });
    const cash = variant(compareAcquisition(comp, profile), 'cash');
    expect(cash.vatNet).toBe(3800);
    expect(cash.incomeTaxNet).toBe(8000);
    expect(cash.totalCost).toBe(12000);
  });

  it('besteuert einen Veräußerungsgewinn über dem Buchwert', () => {
    const comp = baseComparison({
      listPrice: 47600,
      purchasePrice: 47600,
      valueModel: {
        mode: 'points',
        firstYearLossPct: 0,
        annualLossPct: 0,
        points: [{ month: 36, valuePct: 0.6 }],
      },
      tax: {
        mode: 'business',
        vatDeductible: true,
        vatRate: 0.19,
        incomeTaxRate: 0.4,
        depreciationMonths: 72,
        spreadLeaseDownPayment: true,
      },
    });
    const cash = variant(compareAcquisition(comp, profile), 'cash');
    // Netto-Erlös 24.000 € − Buchwert 20.000 € = 4.000 € Gewinn → 1.600 € Steuer
    expect(cash.incomeTaxNet).toBe(8000 - 1600);
  });

  it('setzt Leasingraten netto als Betriebsausgabe an', () => {
    const comp = baseComparison({
      lease: {
        monthlyRate: 119,
        downPayment: 0,
        contractedAnnualKm: 15000,
        expectedReturnDamages: 0,
      },
      tax: {
        mode: 'business',
        vatDeductible: true,
        vatRate: 0.19,
        incomeTaxRate: 0.4,
        depreciationMonths: 72,
        spreadLeaseDownPayment: true,
      },
    });
    const lease = variant(compareAcquisition(comp, profile), 'lease');
    // 36 × 119 € brutto = 36 × 100 € netto + 36 × 19 € Vorsteuer; 40 % von 3.600 € Steuerersparnis
    expect(lease.vatNet).toBe(684);
    expect(lease.incomeTaxNet).toBe(1440);
    expect(lease.totalCost).toBe(4284 - 684 - 1440);
  });
});

describe('Finanzierung im Vergleich', () => {
  it('zieht eine Restschuld am Ende des Betrachtungszeitraums ab', () => {
    const comp = baseComparison({
      financed: {
        enabled: true,
        downPayment: 0,
        nominalRate: 0,
        termMonths: 60,
        balloonPayment: 0,
        oneTimeFee: 0,
        guaranteedBuyback: false,
      },
    });
    const res = compareAcquisition(comp, profile);
    const fin = variant(res, 'financed');
    // 0 %: 500 € × 36 gezahlt, 12.000 € Restschuld, 18.000 € Fahrzeugwert
    expect(fin.regularPayments).toBe(18000);
    expect(fin.remainingDebt).toBe(12000);
    expect(fin.totalCost).toBe(12000);
    expect(res.warnings.some((w) => w.includes('Restschuld'))).toBe(true);
  });

  it('nutzt bei Rückkaufgarantie mindestens die Schlussrate als Endwert', () => {
    const comp = baseComparison({
      financed: {
        enabled: true,
        downPayment: 0,
        nominalRate: 0,
        termMonths: 36,
        balloonPayment: 20000,
        oneTimeFee: 0,
        guaranteedBuyback: true,
      },
    });
    const fin = variant(compareAcquisition(comp, profile), 'financed');
    expect(fin.endPayments).toBeCloseTo(20000, 0);
    expect(fin.endAssetValue).toBe(20000);
    expect(fin.totalCost).toBeCloseTo(10000, 0);
  });
});

describe('Startwerte', () => {
  it('erzeugt einen gültigen Vergleich', () => {
    const comp = createDefaultAcquisition({ purchasePrice: 38500 });
    expect(AcquisitionComparisonSchema.parse(comp)).toEqual(comp);
    const res = compareAcquisition(comp, profile);
    expect(res.variants).toHaveLength(3);
    expect(res.cheapest).not.toBeNull();
  });

  it('übernimmt den einzigen Kredit des Projekts in die Finanzierung', () => {
    const loan = LoanSchema.parse({
      id: 'l1',
      name: 'Ratenkredit',
      type: 'installment',
      principal: 30000,
      firstPaymentDate: '2025-10-31',
      nominalRate: 0.0549,
      termMonths: 60,
    });
    const comp = createDefaultAcquisition({ purchasePrice: 38500, loans: [loan] });
    expect(comp.startDate).toBe('2025-09-30');
    expect(comp.horizonMonths).toBe(60);
    expect(comp.financed).toMatchObject({ downPayment: 8500, nominalRate: 0.0549, termMonths: 60 });
    const res = compareAcquisition(comp, profile);
    const financed = res.variants.find((v) => v.kind === 'financed');
    expect(financed).toBeDefined();
  });

  it('bleibt bei mehreren Krediten bei den Standardwerten', () => {
    const loans = [1, 2].map((i) =>
      LoanSchema.parse({ id: `l${i}`, name: `Kredit ${i}`, principal: 10000, termMonths: 60 })
    );
    const comp = createDefaultAcquisition({ purchasePrice: 38500, loans });
    expect(comp.horizonMonths).toBe(48);
    expect(comp.financed.downPayment).toBe(7700);
  });
});
