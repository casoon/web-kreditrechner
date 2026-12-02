import { annuityPaymentForTerm, d, monthsBetween, roundCent, TWELVE, toNumber } from './math.ts';
import { calculateLoanSchedule } from './schedule.ts';
import type { EngineSettings, FinancingEvent, Loan } from './types.ts';

export type RefinancingKind =
  | 'prolongation'
  | 'lender_switch'
  | 'full_redemption'
  | 'partial_redemption'
  | 'consolidation'
  | 'rate_adjustment'
  | 'repayment_rate_adjustment'
  | 'term_adjustment'
  | 'variable'
  | 'forward';

export const REFINANCING_KIND_LABELS: Record<RefinancingKind, string> = {
  prolongation: 'Prolongation (Verlängerung)',
  lender_switch: 'Umschuldung (Kreditgeberwechsel)',
  full_redemption: 'Vollständige Ablösung',
  partial_redemption: 'Teilablösung aus Eigenmitteln',
  consolidation: 'Zusammenführung mehrerer Darlehen',
  rate_adjustment: 'Änderung der Monatsrate',
  repayment_rate_adjustment: 'Änderung des Tilgungssatzes',
  term_adjustment: 'Änderung der Gesamtlaufzeit',
  variable: 'Variables Darlehen',
  forward: 'Forward-Darlehen (mit Zinsaufschlag)',
};

export type RefinancingMode =
  | 'keep_payment'
  | 'keep_repayment_amount'
  | 'keep_repayment_rate'
  | 'keep_payoff_date'
  | 'target_payoff_date'
  | 'max_monthly_payment';

export const REFINANCING_MODE_LABELS: Record<RefinancingMode, string> = {
  keep_payment: 'Monatsrate konstant halten',
  keep_repayment_amount: 'Tilgungsbetrag konstant halten',
  keep_repayment_rate: 'Tilgungssatz konstant halten',
  keep_payoff_date: 'Ursprüngliches Entschuldungsdatum halten',
  target_payoff_date: 'Gewünschtes Entschuldungsdatum erreichen',
  max_monthly_payment: 'Maximale Monatsrate vorgeben',
};

export interface RefinancingInput {
  kind: RefinancingKind;
  mode: RefinancingMode;
  refinanceDate: string;
  balanceAtDate: number;
  previousNominalRate: number;
  previousMonthlyPayment: number;
  previousPayoffDate?: string | null;
  newNominalRate: number;
  forwardSpread?: number;
  fixedRateMonths: number;
  oneTimeRedemption: number;
  refinancingFees: number;
  desiredMonthlyPayment?: number;
  desiredRepaymentRate?: number;
  targetPayoffDate?: string;
  targetTermMonths?: number;
  horizonCheckDate?: string;
}

export interface RefinancingSimulationResult {
  effectiveNominalRate: number;
  newPrincipal: number;
  previousMonthlyInterest: number;
  previousMonthlyRepayment: number;
  newMonthlyPayment: number;
  newMonthlyInterest: number;
  newMonthlyRepayment: number;
  monthlyInterestDelta: number;
  monthlyRepaymentDelta: number;
  balanceAtHorizon: number | null;
  remainingMonths: number | null;
  payoffDate: string | null;
  totalFutureInterest: number;
  insufficientPayment: boolean;
  generatedEvent: FinancingEvent;
}

export function simulateRefinancing(
  input: RefinancingInput,
  settings?: Partial<EngineSettings>
): RefinancingSimulationResult {
  const effectiveRate =
    input.kind === 'forward'
      ? input.newNominalRate + (input.forwardSpread ?? 0)
      : input.newNominalRate;

  const prevInterest = toNumber(
    roundCent(d(input.balanceAtDate).mul(d(input.previousNominalRate)).div(TWELVE))
  );
  const prevRepayment = Math.max(
    0,
    toNumber(roundCent(d(input.previousMonthlyPayment).minus(d(prevInterest))))
  );

  const redemption = Math.min(input.balanceAtDate, Math.max(0, input.oneTimeRedemption));
  const newPrincipal =
    input.kind === 'full_redemption'
      ? 0
      : toNumber(roundCent(d(input.balanceAtDate).minus(d(redemption))));

  const newInterest = toNumber(roundCent(d(newPrincipal).mul(d(effectiveRate)).div(TWELVE)));

  let newPayment = input.previousMonthlyPayment;

  if (input.kind === 'full_redemption' || newPrincipal <= 0) {
    newPayment = 0;
  } else {
    switch (input.mode) {
      case 'keep_payment':
        newPayment = input.desiredMonthlyPayment ?? input.previousMonthlyPayment;
        break;
      case 'keep_repayment_amount':
        newPayment = toNumber(roundCent(d(newInterest).plus(d(prevRepayment))));
        break;
      case 'keep_repayment_rate': {
        const repRate =
          input.desiredRepaymentRate ??
          (input.balanceAtDate > 0 ? (prevRepayment * 12) / input.balanceAtDate : 0.02);
        newPayment = toNumber(
          roundCent(
            d(newPrincipal)
              .mul(d(effectiveRate).plus(d(repRate)))
              .div(TWELVE)
          )
        );
        break;
      }
      case 'keep_payoff_date': {
        const months = input.previousPayoffDate
          ? Math.max(1, monthsBetween(input.refinanceDate, input.previousPayoffDate))
          : (input.targetTermMonths ?? 180);
        newPayment = toNumber(annuityPaymentForTerm(d(newPrincipal), d(effectiveRate), months));
        break;
      }
      case 'target_payoff_date': {
        const months = input.targetPayoffDate
          ? Math.max(1, monthsBetween(input.refinanceDate, input.targetPayoffDate))
          : (input.targetTermMonths ?? 180);
        newPayment = toNumber(annuityPaymentForTerm(d(newPrincipal), d(effectiveRate), months));
        break;
      }
      case 'max_monthly_payment':
        newPayment = input.desiredMonthlyPayment ?? input.previousMonthlyPayment;
        break;
    }
  }

  const newRepayment = Math.max(0, toNumber(roundCent(d(newPayment).minus(d(newInterest)))));
  const insufficientPayment = newPrincipal > 0 && newPayment <= newInterest;

  // Simulate forward schedule for the refinanced balance
  let balanceAtHorizon: number | null = null;
  let remainingMonths: number | null = null;
  let payoffDate: string | null = null;
  let totalFutureInterest = 0;

  if (newPrincipal > 0 && !insufficientPayment) {
    const tempLoan: Loan = {
      id: 'sim-refi',
      name: 'Simulation',
      lender: '',
      type: input.kind === 'variable' ? 'variable' : 'annuity',
      status: 'active',
      historicalScheduleMode: 'full',
      principal: newPrincipal,
      firstPaymentDate: input.refinanceDate,
      nominalRate: effectiveRate,
      monthlyPayment: newPayment,
      paymentInterval: 'monthly',
      gracePeriodMonths: 0,
      payInterestDuringGrace: true,
      oneTimeFee: input.refinancingFees,
      recurringFee: 0,
      specialRepaymentRight: { enabled: false },
      allowRepaymentRateChange: false,
      allowNegativeAmortization: false,
      events: [],
      provenance: {},
    };
    const sim = calculateLoanSchedule(tempLoan, settings);
    totalFutureInterest = sim.totalInterest;
    payoffDate = sim.payoffDate;
    remainingMonths = sim.isFullyPaidOff ? sim.periods.length : null;

    if (input.horizonCheckDate) {
      const targetMonths = Math.max(0, monthsBetween(input.refinanceDate, input.horizonCheckDate));
      const idx = Math.min(sim.periods.length - 1, Math.max(0, targetMonths - 1));
      balanceAtHorizon =
        targetMonths === 0 ? newPrincipal : (sim.periods[idx]?.closingBalance ?? 0);
    }
  } else if (newPrincipal === 0) {
    balanceAtHorizon = 0;
    remainingMonths = 0;
    payoffDate = input.refinanceDate;
  }

  const generatedEvent: FinancingEvent = {
    id: `ev-refi-${Date.now()}`,
    type:
      input.kind === 'full_redemption'
        ? 'full_repayment'
        : input.kind === 'lender_switch'
          ? 'refinancing'
          : input.kind === 'partial_redemption'
            ? 'partial_redemption'
            : 'prolongation',
    date: input.refinanceDate,
    status: 'simulated',
    label: `${REFINANCING_KIND_LABELS[input.kind]} (${(effectiveRate * 100).toFixed(2).replace('.', ',')} %)`,
    newNominalRate: effectiveRate,
    newMonthlyPayment: newPayment,
    amount: redemption > 0 ? redemption : undefined,
    fees: input.refinancingFees > 0 ? input.refinancingFees : undefined,
  };

  return {
    effectiveNominalRate: effectiveRate,
    newPrincipal,
    previousMonthlyInterest: prevInterest,
    previousMonthlyRepayment: prevRepayment,
    newMonthlyPayment: newPayment,
    newMonthlyInterest: newInterest,
    newMonthlyRepayment: newRepayment,
    monthlyInterestDelta: toNumber(roundCent(d(newInterest).minus(d(prevInterest)))),
    monthlyRepaymentDelta: toNumber(roundCent(d(newRepayment).minus(d(prevRepayment)))),
    balanceAtHorizon,
    remainingMonths,
    payoffDate,
    totalFutureInterest,
    insufficientPayment,
    generatedEvent,
  };
}
