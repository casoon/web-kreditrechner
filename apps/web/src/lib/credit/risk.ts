import { annuityPaymentForTerm, d, roundCent, TWELVE, toNumber } from './math.ts';
import { calculateLoanSchedule } from './schedule.ts';
import type { EngineSettings, Loan } from './types.ts';

export interface InterestMatrixRow {
  nominalRate: number;
  monthlyInterest: number;
  monthlyRepayment: number;
  necessaryPaymentToKeepRepayment: number;
  remainingMonths: number | null;
  totalFutureInterest: number;
  payoffDate: string | null;
  interestDeltaPerMonth: number;
  extraCapitalForSameInterest: number;
  rateInsufficient: boolean;
}

export interface InterestRiskHeatmapCell {
  nominalRate: number;
  monthlyPayment: number;
  remainingMonths: number | null;
  totalFutureInterest: number;
  insufficient: boolean;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
}

export interface InterestRiskAnalysis {
  balanceAtDate: number;
  currentMonthlyPayment: number;
  baselineMonthlyInterest: number;
  baselineMonthlyRepayment: number;
  tippingPointRate: number;
  matrix: InterestMatrixRow[];
  heatmapRates: number[];
  heatmapPayments: number[];
  heatmapCells: InterestRiskHeatmapCell[];
}

export function calculateInterestRiskAnalysis(params: {
  balanceAtDate: number;
  startDate: string;
  currentMonthlyPayment: number;
  baselineMonthlyInterest: number;
  rates?: number[];
  paymentSteps?: number[];
  settings?: Partial<EngineSettings>;
}): InterestRiskAnalysis {
  const { balanceAtDate, startDate, currentMonthlyPayment, baselineMonthlyInterest, settings } =
    params;

  const baselineMonthlyRepayment = Math.max(0, currentMonthlyPayment - baselineMonthlyInterest);
  const tippingPointRate =
    balanceAtDate > 0
      ? toNumber(d(currentMonthlyPayment).mul(TWELVE).div(d(balanceAtDate)).toDecimalPlaces(6))
      : 0;

  const rates = params.rates ?? [
    0, 0.01, 0.02, 0.025, 0.03, 0.035, 0.04, 0.045, 0.05, 0.06, 0.07, 0.08, 0.1,
  ];
  const matrix: InterestMatrixRow[] = [];

  for (const rate of rates) {
    const monthlyInterest = toNumber(roundCent(d(balanceAtDate).mul(d(rate)).div(TWELVE)));
    const monthlyRepayment = Math.max(
      0,
      toNumber(roundCent(d(currentMonthlyPayment).minus(d(monthlyInterest))))
    );
    const rateInsufficient = balanceAtDate > 0 && currentMonthlyPayment <= monthlyInterest;
    const necessaryPaymentToKeepRepayment = toNumber(
      roundCent(d(monthlyInterest).plus(d(baselineMonthlyRepayment)))
    );

    // Capital required so that (balance - capital) * rate / 12 <= baselineMonthlyInterest
    let extraCapitalForSameInterest = 0;
    if (rate > 0 && monthlyInterest > baselineMonthlyInterest) {
      const targetBal = d(baselineMonthlyInterest).mul(TWELVE).div(d(rate));
      extraCapitalForSameInterest = Math.max(
        0,
        toNumber(roundCent(d(balanceAtDate).minus(targetBal)))
      );
    }

    let remainingMonths: number | null = null;
    let totalFutureInterest = 0;
    let payoffDate: string | null = null;

    if (!rateInsufficient && balanceAtDate > 0) {
      const tempLoan: Loan = {
        id: `risk-${rate}`,
        name: 'Zinsrisiko',
        lender: '',
        type: 'annuity',
        status: 'active',
        historicalScheduleMode: 'full',
        principal: balanceAtDate,
        firstPaymentDate: startDate,
        nominalRate: rate,
        monthlyPayment: currentMonthlyPayment,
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
      const sim = calculateLoanSchedule(tempLoan, settings);
      remainingMonths = sim.isFullyPaidOff ? sim.periods.length : null;
      totalFutureInterest = sim.totalInterest;
      payoffDate = sim.payoffDate;
    }

    matrix.push({
      nominalRate: rate,
      monthlyInterest,
      monthlyRepayment,
      necessaryPaymentToKeepRepayment,
      remainingMonths,
      totalFutureInterest,
      payoffDate,
      interestDeltaPerMonth: toNumber(
        roundCent(d(monthlyInterest).minus(d(baselineMonthlyInterest)))
      ),
      extraCapitalForSameInterest,
      rateInsufficient,
    });
  }

  // Heatmap: selected rates x monthly payment steps
  const heatmapRates = [0.02, 0.03, 0.035, 0.04, 0.045, 0.05, 0.06];
  const basePay = Math.max(100, Math.round(currentMonthlyPayment / 50) * 50);
  const heatmapPayments = params.paymentSteps ?? [
    Math.max(100, basePay - 200),
    Math.max(100, basePay - 100),
    basePay,
    basePay + 150,
    basePay + 300,
    basePay + 500,
  ];

  const heatmapCells: InterestRiskHeatmapCell[] = [];
  for (const rate of heatmapRates) {
    for (const payment of heatmapPayments) {
      const mInt = toNumber(roundCent(d(balanceAtDate).mul(d(rate)).div(TWELVE)));
      const insufficient = balanceAtDate > 0 && payment <= mInt;
      if (insufficient) {
        heatmapCells.push({
          nominalRate: rate,
          monthlyPayment: payment,
          remainingMonths: null,
          totalFutureInterest: Number.POSITIVE_INFINITY,
          insufficient: true,
          riskLevel: 'critical',
        });
        continue;
      }

      // Fast closed-form / schedule check
      const tempLoan: Loan = {
        id: `hm-${rate}-${payment}`,
        name: 'Heatmap',
        lender: '',
        type: 'annuity',
        status: 'active',
        historicalScheduleMode: 'full',
        principal: balanceAtDate,
        firstPaymentDate: startDate,
        nominalRate: rate,
        monthlyPayment: payment,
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
      const sim = calculateLoanSchedule(tempLoan, { ...settings, maxHorizonMonths: 600 });
      const months = sim.isFullyPaidOff ? sim.periods.length : null;
      const riskLevel: InterestRiskHeatmapCell['riskLevel'] =
        months === null || months > 360
          ? 'critical'
          : months > 240
            ? 'high'
            : months > 160
              ? 'medium'
              : 'low';

      heatmapCells.push({
        nominalRate: rate,
        monthlyPayment: payment,
        remainingMonths: months,
        totalFutureInterest: sim.totalInterest,
        insufficient: false,
        riskLevel,
      });
    }
  }

  return {
    balanceAtDate,
    currentMonthlyPayment,
    baselineMonthlyInterest,
    baselineMonthlyRepayment,
    tippingPointRate,
    matrix,
    heatmapRates,
    heatmapPayments,
    heatmapCells,
  };
}

export function requiredPaymentForTargetYears(
  balance: number,
  nominalRate: number,
  years: number
): number {
  return toNumber(
    annuityPaymentForTerm(d(balance), d(nominalRate), Math.max(1, Math.round(years * 12)))
  );
}
