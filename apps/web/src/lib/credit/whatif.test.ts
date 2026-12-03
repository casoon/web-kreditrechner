import { describe, expect, it } from 'vitest';
import { createDemoProject } from './demo.ts';
import { applyScenarioToProject } from './scenario.ts';
import { calculateProjectSchedule } from './schedule.ts';
import { type Loan, LoanSchema } from './types.ts';
import {
  buildWhatIfScenario,
  checkSpecialRepaymentRight,
  simulateWhatIf,
  withFollowUpRate,
} from './whatif.ts';

function makeLoan(overrides: Partial<Loan> = {}): Loan {
  return LoanSchema.parse({
    id: 'l1',
    name: 'Testdarlehen',
    principal: 200000,
    firstPaymentDate: '2020-01-31',
    nominalRate: 0.02,
    monthlyPayment: 1000,
    fixedRateEndDate: '2029-12-31',
    specialRepaymentRight: { enabled: true, maxAnnualPercent: 0.05 },
    ...overrides,
  });
}

const START = '2025-06-30';
const RATES = [0.03, 0.04, 0.05];

describe('Was wäre wenn: Anschlusszins', () => {
  it('setzt den Anschlusszins ab dem Tag nach dem Zinsbindungsende', () => {
    const loan = withFollowUpRate(makeLoan(), START, 0.04);
    const ev = loan.events.find((e) => e.id === 'wi-anschluss');
    expect(ev?.date).toBe('2030-01-01');
    expect(ev?.newNominalRate).toBe(0.04);
  });

  it('ersetzt angenommene Anschlusszinsen, lässt bestätigte stehen', () => {
    const loan = makeLoan({
      events: [
        {
          id: 'a',
          type: 'prolongation',
          date: '2030-01-01',
          status: 'simulated',
          newNominalRate: 0.035,
        },
        {
          id: 'b',
          type: 'interest_change',
          date: '2024-01-01',
          status: 'confirmed',
          newNominalRate: 0.02,
        },
      ],
    });
    const out = withFollowUpRate(loan, START, 0.05);
    expect(out.events.find((e) => e.id === 'a')?.newNominalRate).toBe(0.05);
    expect(out.events.find((e) => e.id === 'b')?.newNominalRate).toBe(0.02);
    expect(out.events.some((e) => e.id === 'wi-anschluss')).toBe(false);
  });

  it('ohne Änderungen: keine Differenz, höherer Anschlusszins kostet mehr Zinsen', () => {
    const res = simulateWhatIf({
      loan: makeLoan(),
      start: START,
      followUpRates: RATES,
      changes: {},
    });
    expect(res.rates.map((r) => r.interestDelta)).toEqual([0, 0, 0]);
    const [low, mid, high] = res.rates;
    expect(low?.base.interest).toBeLessThan(mid?.base.interest ?? 0);
    expect(mid?.base.interest).toBeLessThan(high?.base.interest ?? 0);
    expect(res.followUpRateApplies).toBe(true);
  });
});

describe('Was wäre wenn: Sondertilgung', () => {
  const res = simulateWhatIf({
    loan: makeLoan(),
    start: START,
    followUpRates: RATES,
    changes: { oneTime: { date: '2026-01-31', amount: 10000 } },
  });

  it('senkt Zinsen und Restschuld bis zum Zinsbindungsende', () => {
    const u = res.untilFixedEnd;
    expect(u).not.toBeNull();
    expect(u?.interestChanged).toBeLessThan(u?.interestBase ?? 0);
    // Gleiche Rate, weniger Zinsen: Restschuld sinkt um mehr als die Sondertilgung
    expect((u?.balanceBase ?? 0) - (u?.balanceChanged ?? 0)).toBeGreaterThan(10000);
    expect(res.extraSpecialRepayment).toBe(10000);
  });

  it('spart bei höherem Anschlusszins mehr und verkürzt die Laufzeit', () => {
    const [low, , high] = res.rates;
    expect(low?.interestDelta).toBeLessThan(0);
    expect(high?.interestDelta).toBeLessThan(low?.interestDelta ?? 0);
    expect(low?.monthsEarlier).toBeGreaterThan(0);
  });

  it('meldet keine Überschreitung innerhalb von 5 % im Jahr', () => {
    expect(res.rightIssues).toEqual([]);
  });
});

describe('Was wäre wenn: Rate aussetzen', () => {
  const res = simulateWhatIf({
    loan: makeLoan(),
    start: START,
    followUpRates: RATES,
    changes: { paymentChange: { from: '2026-01-31', months: 6, monthlyPayment: 0 } },
  });

  it('kostet Zinsen und verlängert die Laufzeit', () => {
    for (const r of res.rates) {
      expect(r.interestDelta).toBeGreaterThan(0);
      expect(r.monthsEarlier).toBeLessThan(0);
    }
  });

  it('weist darauf hin, dass die Rate die Zinsen nicht deckt', () => {
    expect(res.paymentChangeBelowInterest).toBe(true);
    expect(res.interestAtPaymentChange).toBeGreaterThan(0);
  });

  it('kehrt danach zur vorherigen Rate zurück', () => {
    const [mid] = res.rates;
    expect(mid?.changed.payoffDate).not.toBeNull();
  });
});

describe('Sondertilgungsrecht', () => {
  it('meldet Überschreitung je Kalenderjahr vor Zinsbindungsende', () => {
    const issues = checkSpecialRepaymentRight(makeLoan(), [
      {
        id: 'x',
        type: 'special_repayment',
        date: '2026-03-31',
        status: 'simulated',
        amount: 15000,
      },
      {
        id: 'y',
        type: 'special_repayment',
        date: '2031-03-31',
        status: 'simulated',
        amount: 50000,
      },
    ]);
    expect(issues).toEqual([{ year: 2026, amount: 15000, limit: 10000 }]);
  });

  it('zählt bereits eingetragene Sondertilgungen mit', () => {
    const loan = makeLoan({
      events: [
        {
          id: 'e',
          type: 'special_repayment',
          date: '2026-01-31',
          status: 'confirmed',
          amount: 6000,
        },
      ],
    });
    const issues = checkSpecialRepaymentRight(loan, [
      { id: 'x', type: 'special_repayment', date: '2026-12-31', status: 'simulated', amount: 5000 },
    ]);
    expect(issues[0]?.amount).toBe(11000);
  });

  it('meldet fehlendes Recht ohne Obergrenze', () => {
    const issues = checkSpecialRepaymentRight(
      makeLoan({ specialRepaymentRight: { enabled: false } }),
      [
        {
          id: 'x',
          type: 'special_repayment',
          date: '2026-03-31',
          status: 'simulated',
          amount: 1000,
        },
      ]
    );
    expect(issues).toEqual([{ year: 2026, amount: 1000, limit: null }]);
  });
});

describe('Was wäre wenn als Szenario', () => {
  it('rechnet im Szenario genauso wie in der Was-wäre-wenn-Ansicht', () => {
    const project = createDemoProject();
    const loan = project.loans.find((l) => l.id === 'loan-hauptdarlehen');
    if (!loan) throw new Error('Demo-Darlehen fehlt');
    const changes = { annual: { amount: 5000, fromYear: 2027, toYear: 2032 } };
    const whatIf = simulateWhatIf({ loan, start: '2026-12-01', followUpRates: [0.045], changes });
    const scenario = buildWhatIfScenario({
      loan,
      start: '2026-12-01',
      followUpRate: 0.045,
      changes,
      id: 'sc-test',
      name: 'Test',
      description: '',
      createdAt: '2026-12-01T00:00:00Z',
    });
    const schedule = calculateProjectSchedule(applyScenarioToProject(project, scenario));
    expect(schedule.loanResults[loan.id]?.payoffDate).toBe(whatIf.rates[0]?.changed.payoffDate);
  });
});
