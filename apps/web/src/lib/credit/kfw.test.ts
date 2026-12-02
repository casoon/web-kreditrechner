import { describe, expect, it } from 'vitest';
import { createDemoProject } from './demo.ts';
import {
  applyKfwTemplate,
  findKfwRate,
  type KfwCatalog,
  KfwCatalogSchema,
  loadKfwCatalog,
  nearestKfwRates,
  resolveKfwRate,
} from './kfw.ts';
import { calculateLoanSchedule } from './schedule.ts';
import { type Loan, LoanSchema } from './types.ts';

const fixture: KfwCatalog = KfwCatalogSchema.parse({
  stand: '2026-12-01',
  notice: 'Testdaten',
  sources: [
    {
      id: 'src-a',
      title: 'Merkblatt',
      publisher: 'KfW',
      url: 'https://www.kfw.de/test.pdf',
      stand: '2026-11-01',
      kind: 'official',
    },
  ],
  programmes: [
    {
      id: '124',
      number: '124',
      name: 'Wohneigentumsprogramm',
      status: 'active',
      purpose: 'Kauf oder Bau selbst genutzten Wohneigentums',
      maxAmount: 100000,
      maxAmountNote: 'bis 100.000 € je Vorhaben',
      paymentInterval: 'monthly',
      specialRepayment: { freeDuringFixedRate: false, note: 'Teilrückzahlungen ausgeschlossen' },
      variants: [
        {
          id: '25-10',
          label: '4–25 Jahre, 10 Jahre Zinsbindung',
          minTermYears: 4,
          maxTermYears: 25,
          minGraceYears: 1,
          maxGraceYears: 5,
          fixedRateYears: 10,
          defaultTermYears: 25,
          defaultGraceYears: 1,
        },
      ],
      sourceRefs: ['src-a'],
    },
    {
      id: '153',
      number: '153',
      name: 'Energieeffizient Bauen',
      status: 'discontinued',
      availableUntil: '2021-06-30',
      purpose: 'Neubau',
      maxAmountNote: 'unbekannt',
      specialRepayment: { freeDuringFixedRate: null, note: 'nicht belegt' },
      variants: [
        {
          id: '30-10',
          label: '4–30 Jahre',
          minTermYears: 4,
          maxTermYears: 30,
          maxGraceYears: 5,
          fixedRateYears: null,
          defaultTermYears: 20,
          defaultGraceYears: 0,
        },
      ],
      sourceRefs: ['src-a'],
    },
  ],
  rates: [
    {
      programmeId: '124',
      variantId: '25-10',
      validFrom: '2017-10-01',
      validTo: '2017-12-31',
      nominalRate: 0.015,
      effectiveRate: 0.0151,
      sourceRef: 'src-a',
    },
    {
      programmeId: '124',
      variantId: '25-10',
      validFrom: '2019-07-01',
      validTo: '2019-07-31',
      nominalRate: 0.0075,
      sourceRef: 'src-a',
    },
  ],
});

function baseLoan(overrides: Partial<Loan> = {}): Loan {
  return LoanSchema.parse({
    id: 'loan-x',
    name: 'Neues Darlehen 2',
    lender: '',
    type: 'annuity',
    principal: 50000,
    nominalRate: 0.035,
    monthlyPayment: 350,
    firstPaymentDate: '2027-01-31',
    provenance: { principal: 'confirmed' },
    ...overrides,
  });
}

describe('KfW-Programmdaten', () => {
  it('bundled catalog passes the schema and cites only KfW or federal sources', async () => {
    const catalog = await loadKfwCatalog();
    expect(catalog.programmes.map((p) => p.id)).toEqual(
      expect.arrayContaining(['124', '300', '308', '297', '298', '261', '159', '153', '151', '152'])
    );
    for (const s of catalog.sources) {
      expect(s.url).toMatch(
        /^https:\/\/(www\.kfw\.de|web\.archive\.org\/web\/\d{14}\/https?:\/\/(www\.)?kfw-formularsammlung\.de|www\.kfw-formularsammlung\.de|www\.bmwsb\.bund\.de)\//
      );
    }
    // Keine überlappenden Zeiträume je Variante
    const byVariant = new Map<string, string[][]>();
    for (const r of catalog.rates) {
      const key = `${r.programmeId}/${r.variantId}`;
      byVariant.set(key, [...(byVariant.get(key) ?? []), [r.validFrom, r.validTo]]);
    }
    for (const ranges of byVariant.values()) {
      const sorted = ranges.toSorted((x, y) => (x[0] < y[0] ? -1 : 1));
      for (let i = 1; i < sorted.length; i++) {
        expect(sorted[i]?.[0] > (sorted[i - 1]?.[1] ?? '')).toBe(true);
      }
    }
  });

  it('knows the 124 rates around the demo contract and leaves archive gaps empty', async () => {
    const catalog = await loadKfwCatalog();
    const sept2017 = findKfwRate(catalog, '124', '25-3-10', '2017-09-15');
    expect(sept2017?.nominalRate).toBe(0.015);
    expect(sept2017?.effectiveRate).toBe(0.0151);
    expect(catalog.sources.find((s) => s.id === sept2017?.sourceRef)?.kind).toBe(
      'archived_official'
    );
    // 03.10.2017 bis 26.06.2018 ist der Konditionenanzeiger nicht archiviert
    expect(resolveKfwRate(catalog, '124', '25-3-10', '2017-11-15')).toBeNull();
    const near = nearestKfwRates(catalog, '124', '25-3-10', '2017-11-15');
    expect(near.before?.validTo).toBe('2017-10-02');
    expect(near.after?.validFrom).toBe('2018-06-27');
    expect(near.after?.nominalRate).toBe(0.0165);
    expect(findKfwRate(catalog, '124', '25-3-10', '2019-09-01')?.nominalRate).toBe(0.0075);
  });

  it('uses the current rate only as an assumption for dates after the catalog stand', async () => {
    const catalog = await loadKfwCatalog();
    const today = resolveKfwRate(catalog, '124', '25-3-10', catalog.stand);
    expect(today?.basis).toBe('sourced');
    expect(today?.rate.nominalRate).toBe(0.0447);
    const later = resolveKfwRate(catalog, '124', '25-3-10', '2027-03-01');
    expect(later?.basis).toBe('current');
    expect(later?.rate.nominalRate).toBe(0.0447);
    const { loan, applied, warnings } = applyKfwTemplate(catalog, baseLoan(), {
      programmeId: '124',
      variantId: '25-3-10',
      contractDate: '2027-03-01',
      termYears: 25,
      graceYears: 1,
    });
    expect(loan.nominalRate).toBe(0.0447);
    expect(applied.nominalRate).toBe('planned');
    expect(warnings[0]).toMatch(/Annahme/);
  });

  it('rejects rates that point to unknown sources or variants', () => {
    const broken = {
      ...fixture,
      rates: [{ ...fixture.rates[0], sourceRef: 'nope', variantId: 'nope' }],
    };
    expect(() => KfwCatalogSchema.parse(broken)).toThrow(/Unbekannte/);
  });

  it('finds a rate only inside a sourced period, never by interpolation', () => {
    expect(findKfwRate(fixture, '124', '25-10', '2017-11-15')?.nominalRate).toBe(0.015);
    expect(findKfwRate(fixture, '124', '25-10', '2018-06-01')).toBeNull();
    const near = nearestKfwRates(fixture, '124', '25-10', '2018-06-01');
    expect(near.before?.validFrom).toBe('2017-10-01');
    expect(near.after?.validFrom).toBe('2019-07-01');
  });
});

describe('applyKfwTemplate', () => {
  it('pre-fills a new loan and marks values as planned or derived, never confirmed', () => {
    const { loan, applied, rate, warnings } = applyKfwTemplate(fixture, baseLoan(), {
      programmeId: '124',
      variantId: '25-10',
      contractDate: '2017-11-15',
      termYears: 25,
      graceYears: 2,
    });
    expect(rate?.rate.nominalRate).toBe(0.015);
    expect(rate?.basis).toBe('sourced');
    expect(warnings).toEqual([]);
    expect(loan.type).toBe('kfw');
    expect(loan.lender).toBe('KfW');
    expect(loan.name).toBe('KfW 124 Wohneigentumsprogramm');
    expect(loan.contractDate).toBe('2017-11-15');
    expect(loan.nominalRate).toBe(0.015);
    expect(loan.effectiveAnnualRate).toBe(0.0151);
    expect(loan.termMonths).toBe(300);
    expect(loan.firstPaymentDate).toBe('2017-12-31');
    expect(loan.gracePeriodMonths).toBe(24);
    expect(loan.repaymentStartDate).toBe('2019-12-31');
    expect(loan.fixedRateEndDate).toBe('2027-10-31');
    expect(loan.paymentInterval).toBe('monthly');
    // Annuität über 23 Jahre nach den Anlaufjahren
    expect(loan.monthlyPayment).toBeCloseTo(214.31, 2);
    expect(loan.specialRepaymentRight.enabled).toBe(false);
    expect(Object.values(applied)).not.toContain('confirmed');
    expect(applied.nominalRate).toBe('derived');
    expect(applied.termMonths).toBe('planned');
    expect(loan.provenance.principal).toBe('confirmed');
    expect(loan.kfwTemplate).toEqual({
      programmeId: '124',
      variantId: '25-10',
      contractDate: '2017-11-15',
      catalogStand: '2026-12-01',
      rateValidFrom: '2017-10-01',
      rateSourceRef: 'src-a',
    });
  });

  it('keeps confirmed fields and shortens the grace period after a confirmed first payment', () => {
    const existing = baseLoan({
      name: 'KfW-Wohneigentum (124)',
      firstPaymentDate: '2019-11-30',
      monthlyPayment: 214.32,
      nominalRate: 0.016,
      provenance: {
        principal: 'confirmed',
        monthlyPayment: 'confirmed',
        firstPaymentDate: 'confirmed',
      },
    });
    const { loan, keptConfirmed } = applyKfwTemplate(fixture, existing, {
      programmeId: '124',
      variantId: '25-10',
      contractDate: '2017-10-20',
      termYears: 25,
      graceYears: 2,
    });
    expect(loan.name).toBe('KfW-Wohneigentum (124)');
    expect(loan.monthlyPayment).toBe(214.32);
    expect(loan.firstPaymentDate).toBe('2019-11-30');
    expect(keptConfirmed).toEqual(expect.arrayContaining(['firstPaymentDate', 'monthlyPayment']));
    expect(loan.nominalRate).toBe(0.015);
    expect(loan.provenance.nominalRate).toBe('derived');
    // Tilgung ab 30.11.2019 laut Vorlage → keine tilgungsfreie Zeit mehr ab der bestätigten ersten Zahlung
    expect(loan.gracePeriodMonths).toBe(0);
  });

  it('leaves the rate untouched and warns when no sourced rate exists', () => {
    const { loan, rate, warnings, applied } = applyKfwTemplate(fixture, baseLoan(), {
      programmeId: '124',
      variantId: '25-10',
      contractDate: '2018-06-01',
      termYears: 10,
      graceYears: 1,
    });
    expect(rate).toBeNull();
    expect(loan.nominalRate).toBe(0.035);
    expect(applied.nominalRate).toBeUndefined();
    expect(warnings[0]).toMatch(/kein belegter Sollzins/);
    expect(loan.kfwTemplate?.rateValidFrom).toBeUndefined();
  });

  it('clamps term and grace to the variant and warns about amount and availability', () => {
    const { loan, warnings } = applyKfwTemplate(fixture, baseLoan({ principal: 150000 }), {
      programmeId: '124',
      variantId: '25-10',
      contractDate: '2017-11-01',
      termYears: 40,
      graceYears: 9,
    });
    expect(loan.termMonths).toBe(300);
    expect(loan.gracePeriodMonths).toBe(60);
    expect(warnings.some((w) => w.includes('Höchstbetrag'))).toBe(true);

    const late = applyKfwTemplate(fixture, baseLoan(), {
      programmeId: '153',
      variantId: '30-10',
      contractDate: '2022-03-01',
      termYears: 20,
      graceYears: 0,
    });
    expect(late.warnings.some((w) => w.includes('nicht im Angebot'))).toBe(true);
    // Zinsbindung über die gesamte Laufzeit
    expect(late.loan.fixedRateEndDate).toBe('2042-02-28');
  });

  it('produces a loan the schedule engine can run', () => {
    const { loan } = applyKfwTemplate(fixture, baseLoan(), {
      programmeId: '124',
      variantId: '25-10',
      contractDate: '2017-11-15',
      termYears: 25,
      graceYears: 2,
    });
    expect(() => LoanSchema.parse(loan)).not.toThrow();
    const result = calculateLoanSchedule(loan);
    const first = result.periods[0];
    expect(first?.isGracePeriod).toBe(true);
    expect(first?.regularRepayment).toBe(0);
    expect(first?.interest).toBeCloseTo(62.5, 2);
    expect(result.periods[24]?.isGracePeriod).toBe(false);
    expect(result.isFullyPaidOff).toBe(true);
    // 276 Annuitäten bis November 2042; die Cent-Rundung der Rate hinterlässt einen Rest
    const nov2042 = result.periods.find((p) => p.date === '2042-11-30');
    expect(nov2042?.closingBalance).toBeLessThan(2);
  });

  it('applies to the demo KfW 124 loan without touching its confirmed data', () => {
    const demoLoan = createDemoProject().loans.find((l) => l.id === 'loan-kfw');
    expect(demoLoan).toBeDefined();
    if (!demoLoan) return;
    const { loan } = applyKfwTemplate(fixture, demoLoan, {
      programmeId: '124',
      variantId: '25-10',
      contractDate: '2017-10-20',
      termYears: 25,
      graceYears: 2,
    });
    expect(loan.principal).toBe(50000);
    expect(loan.monthlyPayment).toBe(214.32);
    expect(loan.fixedRateEndDate).toBe('2027-10-31');
    expect(loan.bankSnapshot?.balance).toBe(37235.56);
  });
});
