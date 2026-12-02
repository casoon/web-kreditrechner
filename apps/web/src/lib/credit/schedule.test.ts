import { describe, expect, it } from 'vitest';
import {
  createDemoProject,
  createDemoProjects,
  DEMO_DATA_VERSION,
  refreshDemoProjects,
} from './demo.ts';
import { resolveLoanParameters } from './inference.ts';
import { addMonths, isLeapYear } from './math.ts';
import {
  calculateLoanSchedule,
  calculateProjectSchedule,
  getStichtagSnapshot,
} from './schedule.ts';
import { LoanSchema } from './types.ts';

describe('Financial engine reference tests', () => {
  const demo = createDemoProject();
  const projectResult = calculateProjectSchedule(demo);
  const haupt = projectResult.loanResults['loan-hauptdarlehen'];
  const kfw = projectResult.loanResults['loan-kfw'];
  const privat = projectResult.loanResults['loan-privat'];

  it('reproduces the confirmed bank balances (Haupt 31.12.2024, KfW 30.06.2026)', () => {
    const haupt85 = haupt?.periods[84];
    expect(haupt85?.date).toBe('2024-12-31');
    expect(haupt?.bankSnapshotDeviation?.modeledBalance).toBeCloseTo(182284.42, 2);
    expect(haupt?.bankSnapshotDeviation?.difference).toBe(0);

    expect(kfw?.bankSnapshotDeviation?.bankBalance).toBe(37235.56);
    expect(Math.abs(kfw?.bankSnapshotDeviation?.difference ?? 1)).toBeLessThanOrEqual(0.85);
    const jul = kfw?.periods.find((p) => p.date === '2026-07-31');
    expect(jul?.interest).toBe(46.54);
  });

  it('matches the report balances for November 2026, October 2027, and end of 2032', () => {
    const at = (res: typeof haupt, date: string) =>
      res?.periods.find((p) => p.date === date)?.closingBalance ?? 0;

    expect(Math.abs(at(haupt, '2026-11-30') - 172598)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(kfw, '2026-11-30') - 36395)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(kfw, '2027-10-31') - 34525.84)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(at(haupt, '2032-12-31') - 139250)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(kfw, '2032-12-31') - 26817)).toBeLessThanOrEqual(1);
    expect(kfw?.periods.find((p) => p.date === '2032-12-31')?.nominalRate).toBeCloseTo(0.035, 6);
  });

  it('matches remaining balance today and at the start of 2033', () => {
    const today = getStichtagSnapshot(demo, projectResult, '2026-12-02');
    expect(Math.abs(today.remainingBalance - 208993)).toBeLessThanOrEqual(1);
    expect(Math.abs(today.repaidCapital - 71007)).toBeLessThanOrEqual(1);

    const snap2032 = getStichtagSnapshot(demo, projectResult, '2032-12-31');
    expect(Math.abs(snap2032.remainingBalance - 166067)).toBeLessThanOrEqual(1);
    const monthlyInterestAt4Pct = (snap2032.remainingBalance * 0.04) / 12;
    expect(Math.abs(monthlyInterestAt4Pct - 554)).toBeLessThanOrEqual(0.5);
  });

  it('does not fabricate historical interest for paid-off summary-only private loan', () => {
    expect(privat?.periods).toHaveLength(0);
    expect(privat?.totalInterest).toBe(0);
    expect(privat?.totalRepayment).toBe(15000);
    expect(privat?.isFullyPaidOff).toBe(true);
  });
});

describe('Financial engine edge cases & invariants', () => {
  it('derives nominalRate from monthlyPayment and initialRepaymentRate', () => {
    const loan = LoanSchema.parse({
      id: 'derive-test',
      name: 'Abgeleitet',
      principal: 180000,
      monthlyPayment: 622.5,
      initialRepaymentRate: 0.025,
    });
    const resolved = resolveLoanParameters(loan);
    expect(resolved.nominalRate).toBeCloseTo(0.0165, 4);
    expect(resolved.derivedFields.nominalRate).toBe('derived');
  });

  it('handles 0% interest loans without negative balances', () => {
    const loan = LoanSchema.parse({
      id: 'zero-rate',
      name: 'Nullprozent',
      principal: 1000,
      nominalRate: 0,
      monthlyPayment: 300,
      firstPaymentDate: '2026-01-31',
    });
    const res = calculateLoanSchedule(loan);
    expect(res.isFullyPaidOff).toBe(true);
    expect(res.periods).toHaveLength(4);
    expect(res.totalInterest).toBe(0);
    expect(res.totalRepayment).toBe(1000);
    expect(res.periods[3]?.totalPayment).toBe(100);
    expect(res.periods[3]?.closingBalance).toBe(0);
  });

  it('handles grace periods and leap years accurately', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2025)).toBe(false);
    expect(addMonths('2024-01-31', 1, true)).toBe('2024-02-29');
    expect(addMonths('2025-01-31', 1, true)).toBe('2025-02-28');

    const loan = LoanSchema.parse({
      id: 'grace-test',
      name: 'Tilgungsfrei',
      principal: 12000,
      nominalRate: 0.06,
      monthlyPayment: 500,
      gracePeriodMonths: 2,
      firstPaymentDate: '2024-01-31',
    });
    const res = calculateLoanSchedule(loan);
    expect(res.periods[0]?.isGracePeriod).toBe(true);
    expect(res.periods[0]?.regularRepayment).toBe(0);
    expect(res.periods[0]?.interest).toBe(60);
    expect(res.periods[1]?.date).toBe('2024-02-29');
    expect(res.periods[2]?.isGracePeriod).toBe(false);
    expect(res.periods[2]?.regularRepayment).toBe(440);
  });

  it('respects bank balance snapshot override and reports deviation', () => {
    const loan = LoanSchema.parse({
      id: 'bank-override',
      name: 'Mit Bankauszug',
      principal: 100000,
      nominalRate: 0.03,
      monthlyPayment: 1000,
      firstPaymentDate: '2025-01-31',
      bankSnapshot: {
        date: '2025-06-30',
        balance: 95000,
        sourceNote: 'Kontoauszug Q2',
      },
    });
    const res = calculateLoanSchedule(loan);
    const june = res.periods[5];
    expect(june?.date).toBe('2025-06-30');
    expect(june?.closingBalance).toBe(95000);
    expect(june?.bankSnapshotApplied).toBe(true);
    expect(res.bankSnapshotDeviation).toBeDefined();
    expect(res.bankSnapshotDeviation?.bankBalance).toBe(95000);
  });

  it('warns on insufficient payment and supports opt-in negative amortization', () => {
    const noNeg = LoanSchema.parse({
      id: 'insuff-no-neg',
      name: 'Zu niedrige Rate',
      principal: 100000,
      nominalRate: 0.06,
      monthlyPayment: 400, // interest is 500
      firstPaymentDate: '2026-01-31',
      allowNegativeAmortization: false,
    });
    const resNoNeg = calculateLoanSchedule(noNeg);
    expect(resNoNeg.insufficientPaymentWarning).toBe(true);
    expect(resNoNeg.periods[0]?.closingBalance).toBe(100000);

    const withNeg = LoanSchema.parse({
      ...noNeg,
      id: 'insuff-neg',
      allowNegativeAmortization: true,
    });
    const resNeg = calculateLoanSchedule(withNeg, { maxHorizonMonths: 12 });
    expect(resNeg.insufficientPaymentWarning).toBe(true);
    expect(resNeg.periods[0]?.isNegativeAmortization).toBe(true);
    expect(resNeg.periods[0]?.closingBalance).toBe(100100);
  });

  it('treats loan consolidation as structural transfer, not repayment', () => {
    const loan = LoanSchema.parse({
      id: 'consolidate-out',
      name: 'Alt-Darlehen',
      principal: 40000,
      nominalRate: 0.02,
      monthlyPayment: 500,
      firstPaymentDate: '2026-01-31',
      events: [
        {
          id: 'ev-cons',
          type: 'loan_consolidation',
          date: '2026-06-30',
          status: 'simulated',
        },
      ],
    });
    const res = calculateLoanSchedule(loan);
    const last = res.periods[res.periods.length - 1];
    expect(last?.date).toBe('2026-06-30');
    expect(last?.closingBalance).toBe(0);
    expect(last?.regularRepayment).toBe(0);
    expect(res.totalRepayment).toBeLessThan(3000);
  });
});

describe('Demo projects', () => {
  it('provides five valid demo projects that all calculate', () => {
    const demos = createDemoProjects();
    expect(demos).toHaveLength(5);
    expect(new Set(demos.map((d) => d.id)).size).toBe(5);
    for (const demo of demos) {
      const result = calculateProjectSchedule(demo);
      for (const loan of demo.loans.filter((l) => l.status === 'active')) {
        expect(result.loanResults[loan.id]?.periods.length).toBeGreaterThan(0);
      }
    }
  });

  it('replaces outdated stored demos, adds new ones and keeps user projects', () => {
    const outdatedDemo = { ...createDemoProject(), name: 'Eigenheim (Demo)', loans: [] };
    const own = { ...createDemoProject(), id: 'project-own', name: 'Mein Kredit' };
    const { projects, replaced } = refreshDemoProjects([outdatedDemo, own], 1);

    expect(replaced).toHaveLength(createDemoProjects().length);
    expect(projects.find((p) => p.id === 'demo-eigenheim')?.name).toBe('Eigenheim mit KfW (Demo)');
    expect(projects.some((p) => p.id === 'demo-hauskauf-2027')).toBe(true);
    expect(projects.find((p) => p.id === 'project-own')?.name).toBe('Mein Kredit');

    const current = refreshDemoProjects([outdatedDemo, own], DEMO_DATA_VERSION);
    expect(current.replaced).toHaveLength(0);
    expect(current.projects[0]?.name).toBe('Eigenheim (Demo)');
  });
});
