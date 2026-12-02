import {
  annuityPaymentForTerm,
  d,
  monthsBetween,
  ONE,
  roundCent,
  TWELVE,
  toNumber,
} from './math.ts';
import { calculateLoanSchedule } from './schedule.ts';
import type { EngineSettings, Loan } from './types.ts';

export interface InterestCapGoalResult {
  expectedBalance: number;
  targetBalance: number;
  requiredExtraCapital: number;
  maxMonthlyInterest: number;
  targetNominalRate: number;
  feasible: boolean;
  reason?: string;
}

export interface CapitalByRateRow {
  nominalRate: number;
  targetBalance: number;
  requiredExtraCapital: number;
}

export interface SavingsGoalResult {
  requiredMonthlySavings: number;
  monthsAvailable: number;
  capitalGap: number;
  feasible: boolean;
  reason?: string;
}

export interface PaymentForPayoffGoalResult {
  requiredMonthlyPayment: number;
  monthsAvailable: number;
  feasible: boolean;
  reason?: string;
}

export interface MaxRateGoalResult {
  maxNominalRate: number;
  feasible: boolean;
  reason?: string;
}

/**
 * Computes required extra capital so that monthly interest at targetNominalRate
 * does not exceed maxMonthlyInterest: targetBalance = maxMonthlyInterest * 12 / rate.
 */
export function solveCapitalForInterestCap(params: {
  expectedBalance: number;
  targetNominalRate: number;
  maxMonthlyInterest: number;
}): InterestCapGoalResult {
  const { expectedBalance, targetNominalRate, maxMonthlyInterest } = params;

  if (maxMonthlyInterest < 0 || expectedBalance < 0) {
    return {
      expectedBalance,
      targetBalance: 0,
      requiredExtraCapital: 0,
      maxMonthlyInterest,
      targetNominalRate,
      feasible: false,
      reason: 'Negative Zielwerte sind nicht zulässig.',
    };
  }

  if (targetNominalRate <= 0) {
    return {
      expectedBalance,
      targetBalance: expectedBalance,
      requiredExtraCapital: 0,
      maxMonthlyInterest,
      targetNominalRate,
      feasible: true,
    };
  }

  const rawTarget = d(maxMonthlyInterest).mul(TWELVE).div(d(targetNominalRate));
  const targetBalance = toNumber(roundCent(rawTarget));
  const requiredExtraCapital = Math.max(
    0,
    toNumber(roundCent(d(expectedBalance).minus(rawTarget)))
  );

  return {
    expectedBalance,
    targetBalance: Math.min(expectedBalance, targetBalance),
    requiredExtraCapital,
    maxMonthlyInterest,
    targetNominalRate,
    feasible: true,
  };
}

export function solveCapitalByRateTable(params: {
  expectedBalance: number;
  maxMonthlyInterest: number;
  rates?: number[];
}): CapitalByRateRow[] {
  const rates = params.rates ?? [0.025, 0.03, 0.035, 0.04, 0.045, 0.05];
  return rates.map((rate) => {
    const res = solveCapitalForInterestCap({
      expectedBalance: params.expectedBalance,
      targetNominalRate: rate,
      maxMonthlyInterest: params.maxMonthlyInterest,
    });
    return {
      nominalRate: rate,
      targetBalance: res.targetBalance,
      requiredExtraCapital: res.requiredExtraCapital,
    };
  });
}

/**
 * Computes required monthly savings (at optional net annual interest rate)
 * to close the gap between availableCapital and requiredCapital by targetDate.
 */
export function solveMonthlySavingsForCapital(params: {
  startDate: string;
  targetDate: string;
  requiredCapital: number;
  availableCapital: number;
  minimumReserve: number;
  netSavingsAnnualRate?: number;
}): SavingsGoalResult {
  const months = monthsBetween(params.startDate, params.targetDate);
  const usableStart = Math.max(0, params.availableCapital - params.minimumReserve);
  const r = (params.netSavingsAnnualRate ?? 0) / 12;

  if (months <= 0) {
    const gap = Math.max(0, params.requiredCapital - usableStart);
    return {
      requiredMonthlySavings: gap,
      monthsAvailable: 0,
      capitalGap: gap,
      feasible: gap <= 0,
      reason:
        gap > 0 ? 'Das Zieldatum liegt in der Vergangenheit oder ist bereits erreicht.' : undefined,
    };
  }

  const grownStart = r > 0 ? d(usableStart).mul(ONE.plus(d(r)).pow(months)) : d(usableStart);
  const gapDec = d(params.requiredCapital).minus(grownStart);

  if (gapDec.lte(0)) {
    return {
      requiredMonthlySavings: 0,
      monthsAvailable: months,
      capitalGap: 0,
      feasible: true,
    };
  }

  let monthly: number;
  if (r > 0) {
    const annuityFactor = ONE.plus(d(r)).pow(months).minus(ONE).div(d(r));
    monthly = toNumber(roundCent(gapDec.div(annuityFactor)));
  } else {
    monthly = toNumber(roundCent(gapDec.div(months)));
  }

  return {
    requiredMonthlySavings: monthly,
    monthsAvailable: months,
    capitalGap: toNumber(roundCent(gapDec)),
    feasible: true,
  };
}

/**
 * Computes required monthly payment to pay off a given balance by targetPayoffDate.
 */
export function solvePaymentForPayoffDate(params: {
  balance: number;
  nominalRate: number;
  startDate: string;
  targetPayoffDate: string;
}): PaymentForPayoffGoalResult {
  const months = monthsBetween(params.startDate, params.targetPayoffDate);
  if (months <= 0) {
    return {
      requiredMonthlyPayment: 0,
      monthsAvailable: 0,
      feasible: false,
      reason: 'Das gewünschte Entschuldungsdatum muss in der Zukunft liegen.',
    };
  }

  const payment = toNumber(annuityPaymentForTerm(d(params.balance), d(params.nominalRate), months));
  return {
    requiredMonthlyPayment: payment,
    monthsAvailable: months,
    feasible: true,
  };
}

/**
 * Numerical bisection solver: finds the maximum nominal interest rate affordable
 * with a given monthly budget such that the loan still pays off within maxMonths.
 */
export function solveMaxAffordableRate(params: {
  balance: number;
  monthlyBudget: number;
  startDate: string;
  maxMonths: number;
  settings?: Partial<EngineSettings>;
}): MaxRateGoalResult {
  const { balance, monthlyBudget, startDate, maxMonths, settings } = params;

  if (balance <= 0) {
    return { maxNominalRate: 1, feasible: true };
  }
  if (monthlyBudget <= 0 || monthlyBudget * maxMonths < balance) {
    return {
      maxNominalRate: 0,
      feasible: false,
      reason:
        'Selbst bei 0 % Zinsen reicht das Budget im gewählten Zeitraum nicht zur vollständigen Tilgung.',
    };
  }

  const testPayoff = (rate: number): boolean => {
    const tempLoan: Loan = {
      id: 'solver-rate',
      name: 'Solver',
      lender: '',
      type: 'annuity',
      status: 'active',
      historicalScheduleMode: 'full',
      principal: balance,
      firstPaymentDate: startDate,
      nominalRate: rate,
      monthlyPayment: monthlyBudget,
      paymentInterval: 'monthly',
      gracePeriodMonths: 0,
      payInterestDuringGrace: true,
      oneTimeFee: 0,
      recurringFee: 0,
      specialRepaymentRight: { enabled: false },
      allowRepaymentRateChange: false,
      allowNegativeAmortization: false,
      events: [],
      provenance: {},
    };
    const sim = calculateLoanSchedule(tempLoan, { ...settings, maxHorizonMonths: maxMonths });
    return sim.isFullyPaidOff && sim.periods.length <= maxMonths;
  };

  let lo = 0;
  let hi = 0.25;
  while (hi < 1 && testPayoff(hi)) {
    hi = Math.min(1, hi * 2);
  }

  for (let iter = 0; iter < 32; iter++) {
    const mid = (lo + hi) / 2;
    if (testPayoff(mid)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return {
    maxNominalRate: toNumber(d(lo).toDecimalPlaces(4)),
    feasible: true,
  };
}
