import { describe, expect, it } from 'vitest';
import { createDemoProject, createDemoProjects } from './demo.ts';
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

  it('matches Hauptdarlehen balance after 90 and 180 payments within cent-rounding tolerance', () => {
    expect(haupt).toBeDefined();
    const p107 = haupt?.periods[89];
    const p180 = haupt?.periods[179];

    expect(p107?.date).toBe('2026-11-30');
    expect(p107?.closingBalance).toBeCloseTo(144099.05, 0);
    expect(Math.abs((p107?.closingBalance ?? 0) - 144099.05)).toBeLessThanOrEqual(0.5);

    expect(p180?.date).toBe('2034-05-31');
    expect(Math.abs((p180?.closingBalance ?? 0) - 103472.22)).toBeLessThanOrEqual(0.5);
  });

  it('matches KfW balance after 66, 96, and 96+60 payments (at 3.50%)', () => {
    expect(kfw).toBeDefined();
    const p85 = kfw?.periods[65];
    const p96 = kfw?.periods[95];
    const p156 = kfw?.periods[155];

    expect(p85?.date).toBe('2026-11-30');
    expect(Math.abs((p85?.closingBalance ?? 0) - 30453.2)).toBeLessThanOrEqual(0.5);

    expect(p96?.date).toBe('2029-05-31');
    expect(Math.abs((p96?.closingBalance ?? 0) - 25901.11)).toBeLessThanOrEqual(0.5);

    expect(p156?.date).toBe('2034-05-31');
    expect(p156?.nominalRate).toBeCloseTo(0.035, 6);
    expect(Math.abs((p156?.closingBalance ?? 0) - 19062.8)).toBeLessThanOrEqual(0.5);
  });

  it('matches combined remaining balance mid 2034 and monthly interest at 4.00%', () => {
    const snap2033 = getStichtagSnapshot(demo, projectResult, '2034-05-31');
    expect(Math.abs(snap2033.remainingBalance - 122535.02)).toBeLessThanOrEqual(1.0);

    const monthlyInterestAt4Pct = (snap2033.remainingBalance * 0.04) / 12;
    expect(Math.abs(monthlyInterestAt4Pct - 408.45)).toBeLessThanOrEqual(0.05);
  });

  it('does not fabricate historical interest for paid-off summary-only private loan', () => {
    expect(privat?.periods).toHaveLength(0);
    expect(privat?.totalInterest).toBe(0);
    expect(privat?.totalRepayment).toBe(12000);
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
  it('provides four valid fictitious projects that all calculate', () => {
    const demos = createDemoProjects();
    expect(demos).toHaveLength(4);
    expect(new Set(demos.map((d) => d.id)).size).toBe(4);
    for (const demo of demos) {
      const result = calculateProjectSchedule(demo);
      for (const loan of demo.loans.filter((l) => l.status === 'active')) {
        expect(result.loanResults[loan.id]?.periods.length).toBeGreaterThan(0);
      }
    }
  });
});
