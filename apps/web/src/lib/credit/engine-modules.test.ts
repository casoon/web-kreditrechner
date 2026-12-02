import { describe, expect, it } from 'vitest';
import { createDemoProject } from './demo.ts';
import {
  decryptExportJson,
  encryptExportJson,
  exportScheduleToCsv,
  parseImportBundle,
  serializeExportBundle,
} from './export.ts';
import { calculateBreakEvenReturn, simulateLiquidity } from './liquidity.ts';
import { simulateRefinancing } from './refinancing.ts';
import { calculateInterestRiskAnalysis } from './risk.ts';
import { evaluateScenarios } from './scenario.ts';
import { calculateProjectSchedule } from './schedule.ts';
import {
  solveCapitalByRateTable,
  solveCapitalForInterestCap,
  solveMaxAffordableRate,
  solveMonthlySavingsForCapital,
  solvePaymentForPayoffDate,
} from './solver.ts';

describe('Refinancing simulator', () => {
  it('simulates KfW prolongation at 3.50% keeping 214.32 EUR rate', () => {
    const res = simulateRefinancing({
      kind: 'prolongation',
      mode: 'keep_payment',
      refinanceDate: '2027-11-30',
      balanceAtDate: 34525.0,
      previousNominalRate: 0.015,
      previousMonthlyPayment: 214.32,
      newNominalRate: 0.035,
      fixedRateMonths: 62,
      oneTimeRedemption: 0,
      refinancingFees: 0,
      horizonCheckDate: '2032-12-31',
    });

    expect(res.previousMonthlyInterest).toBeCloseTo(43.16, 1);
    expect(res.newMonthlyInterest).toBeCloseTo(100.7, 1);
    expect(res.newMonthlyRepayment).toBeCloseTo(113.62, 1);
    expect(res.insufficientPayment).toBe(false);
    expect(Math.abs((res.balanceAtHorizon ?? 0) - 26815.58)).toBeLessThanOrEqual(250);
  });

  it('supports full redemption and zero future interest', () => {
    const res = simulateRefinancing({
      kind: 'full_redemption',
      mode: 'keep_payment',
      refinanceDate: '2027-11-01',
      balanceAtDate: 34525.0,
      previousNominalRate: 0.015,
      previousMonthlyPayment: 214.32,
      newNominalRate: 0.035,
      fixedRateMonths: 0,
      oneTimeRedemption: 34525.0,
      refinancingFees: 0,
    });
    expect(res.newPrincipal).toBe(0);
    expect(res.newMonthlyPayment).toBe(0);
    expect(res.totalFutureInterest).toBe(0);
  });
});

describe('Interest risk & scenarios', () => {
  it('computes tipping point rate and 2033 interest risk matrix', () => {
    const analysis = calculateInterestRiskAnalysis({
      balanceAtDate: 166550.76,
      startDate: '2033-01-31',
      currentMonthlyPayment: 934.57,
      baselineMonthlyInterest: 300.0,
      rates: [0.025, 0.04, 0.05, 0.08],
    });

    expect(analysis.tippingPointRate).toBeCloseTo(0.0673, 3);
    const row4 = analysis.matrix.find((r) => r.nominalRate === 0.04);
    expect(row4?.monthlyInterest).toBeCloseTo(555.17, 1);
    expect(row4?.rateInsufficient).toBe(false);

    const row8 = analysis.matrix.find((r) => r.nominalRate === 0.08);
    expect(row8?.rateInsufficient).toBe(true);
    expect(analysis.heatmapCells.length).toBeGreaterThan(20);
  });

  it('evaluates non-destructive scenarios and computes baseline diffs', () => {
    const demo = createDemoProject();
    const evals = evaluateScenarios(demo, '2035-12-31');
    expect(evals).toHaveLength(3);
    const baseline = evals.find((e) => e.scenario.isBaseline);
    const optimistic = evals.find((e) => e.scenario.id === 'sc-optimistic');
    const pessimistic = evals.find((e) => e.scenario.id === 'sc-pessimistic');

    expect(baseline?.diffToBaseline.totalInterestDiff).toBe(0);
    expect(optimistic?.diffToBaseline.totalInterestDiff ?? 0).toBeLessThan(0);
    expect(pessimistic?.diffToBaseline.totalInterestDiff ?? 0).toBeGreaterThan(0);
  });
});

describe('Liquidity simulator & goal reverse solver', () => {
  it('computes tax-adjusted break-even return and liquidity timeline', () => {
    const demo = createDemoProject();
    const be = calculateBreakEvenReturn(0.04, demo.liquidity);
    // 0.04 / (1 - 0.26375) = 0.054329...
    expect(be.breakEvenPreTaxReturn).toBeCloseTo(0.0543, 3);

    const sim = simulateLiquidity({
      profile: demo.liquidity,
      startDate: '2026-12-01',
      horizonMonths: 72,
      comparisonLoanRate: 0.04,
    });
    expect(sim.timeline).toHaveLength(72);
    expect(sim.finalInvestmentBalance).toBeGreaterThan(sim.finalSavingsBalance);
  });

  it('matches goal calculation (keep monthly interest <= 250.00 EUR at 4.00%)', () => {
    const res = solveCapitalForInterestCap({
      expectedBalance: 122535.02,
      targetNominalRate: 0.04,
      maxMonthlyInterest: 250.0,
    });
    expect(res.feasible).toBe(true);
    expect(res.targetBalance).toBeCloseTo(75000, 0);
    expect(res.requiredExtraCapital).toBeCloseTo(47535.02, 0);

    const table = solveCapitalByRateTable({
      expectedBalance: 122535.02,
      maxMonthlyInterest: 250.0,
    });
    expect(table).toHaveLength(6);
  });

  it('solves savings, payment for payoff date, and max affordable rate', () => {
    const sav = solveMonthlySavingsForCapital({
      startDate: '2026-12-01',
      targetDate: '2034-06-01',
      requiredCapital: 47535,
      availableCapital: 15000,
      minimumReserve: 8000,
      netSavingsAnnualRate: 0.02,
    });
    expect(sav.feasible).toBe(true);
    expect(sav.requiredMonthlySavings).toBeGreaterThan(350);
    expect(sav.requiredMonthlySavings).toBeLessThan(500);

    const pay = solvePaymentForPayoffDate({
      balance: 122535.02,
      nominalRate: 0.04,
      startDate: '2034-06-01',
      targetPayoffDate: '2049-06-01',
    });
    expect(pay.feasible).toBe(true);
    expect(pay.requiredMonthlyPayment).toBeCloseTo(906.38, 0);

    const maxRate = solveMaxAffordableRate({
      balance: 122535.02,
      monthlyBudget: 1100,
      startDate: '2034-06-30',
      maxMonths: 240,
    });
    expect(maxRate.feasible).toBe(true);
    expect(maxRate.maxNominalRate).toBeGreaterThan(0.085);
    expect(maxRate.maxNominalRate).toBeLessThan(0.095);

    const impossible = solveMaxAffordableRate({
      balance: 122535.02,
      monthlyBudget: 500,
      startDate: '2034-06-30',
      maxMonths: 120,
    });
    expect(impossible.feasible).toBe(false);
  });
});

describe('JSON, CSV, and encrypted export/import', () => {
  it('round-trips JSON bundle, CSV schedule, and AES-GCM encrypted export', async () => {
    const demo = createDemoProject();
    const json = serializeExportBundle([demo]);
    const restored = parseImportBundle(json);
    expect(restored.projects[0]?.id).toBe(demo.id);

    const schedule = calculateProjectSchedule(demo);
    const csv = exportScheduleToCsv(
      schedule.loanResults['loan-kfw']?.periods ?? [],
      'KfW-Wohneigentum'
    );
    expect(csv).toContain('Periode;Datum;Darlehen');
    expect(csv).toContain('KfW-Wohneigentum');

    const encrypted = await encryptExportJson(json, 'sicheres-passwort-123');
    const decrypted = await decryptExportJson(encrypted, 'sicheres-passwort-123');
    expect(decrypted).toBe(json);
  });
});
