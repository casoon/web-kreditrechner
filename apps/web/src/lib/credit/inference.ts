import { annuityPaymentForTerm, d, roundCent, TWELVE, toNumber } from './math.ts';
import type { DataQuality, Loan } from './types.ts';

export interface ResolvedLoanParameters {
  nominalRate: number;
  initialRepaymentRate: number;
  monthlyPayment: number;
  derivedFields: Record<string, DataQuality>;
}

/**
 * Resolves missing financial parameters whenever mathematically unambiguous
 * and marks derived fields transparently.
 *
 * Formulas:
 * - nominalRate = (monthlyPayment * 12 / principal) - initialRepaymentRate
 * - initialRepaymentRate = (monthlyPayment * 12 / principal) - nominalRate
 * - monthlyPayment = principal * (nominalRate + initialRepaymentRate) / 12
 * - monthlyPayment (from termMonths) = annuityPaymentForTerm(principal, nominalRate, termMonths)
 *   (with a balloon payment B: (P·q^n − B)·r / (q^n − 1), q = 1 + r)
 */
export function resolveLoanParameters(loan: Loan): ResolvedLoanParameters {
  const derivedFields: Record<string, DataQuality> = { ...loan.provenance };
  const principal = d(loan.principal);

  let nominalRate = loan.nominalRate;
  let initialRepaymentRate = loan.initialRepaymentRate;
  let monthlyPayment = loan.monthlyPayment;

  if (loan.status === 'paid_off' && loan.historicalScheduleMode === 'summary_only') {
    return {
      nominalRate: nominalRate ?? 0,
      initialRepaymentRate: initialRepaymentRate ?? 0,
      monthlyPayment: monthlyPayment ?? 0,
      derivedFields,
    };
  }

  if (principal.gt(0)) {
    if (
      nominalRate === undefined &&
      monthlyPayment !== undefined &&
      initialRepaymentRate !== undefined
    ) {
      const calculated = d(monthlyPayment)
        .mul(TWELVE)
        .div(principal)
        .minus(d(initialRepaymentRate));
      nominalRate = Math.max(0, toNumber(calculated.toDecimalPlaces(6)));
      derivedFields.nominalRate = 'derived';
    } else if (
      initialRepaymentRate === undefined &&
      monthlyPayment !== undefined &&
      nominalRate !== undefined
    ) {
      const calculated = d(monthlyPayment).mul(TWELVE).div(principal).minus(d(nominalRate));
      initialRepaymentRate = Math.max(0, toNumber(calculated.toDecimalPlaces(6)));
      derivedFields.initialRepaymentRate = 'derived';
    } else if (
      monthlyPayment === undefined &&
      nominalRate !== undefined &&
      initialRepaymentRate !== undefined
    ) {
      const calculated = roundCent(
        principal.mul(d(nominalRate).plus(d(initialRepaymentRate))).div(TWELVE)
      );
      monthlyPayment = toNumber(calculated);
      derivedFields.monthlyPayment = 'derived';
    } else if (
      monthlyPayment === undefined &&
      nominalRate !== undefined &&
      loan.termMonths !== undefined &&
      loan.termMonths > 0
    ) {
      if (loan.type === 'bullet') {
        monthlyPayment = toNumber(roundCent(principal.mul(d(nominalRate)).div(TWELVE)));
      } else if (loan.type === 'constant_repayment') {
        const repayment = principal.div(loan.termMonths);
        const firstInterest = principal.mul(d(nominalRate)).div(TWELVE);
        monthlyPayment = toNumber(roundCent(repayment.plus(firstInterest)));
      } else {
        monthlyPayment = toNumber(
          annuityPaymentForTerm(
            principal,
            d(nominalRate),
            loan.termMonths,
            'half_up',
            d(loan.balloonPayment ?? 0)
          )
        );
      }
      derivedFields.monthlyPayment = 'derived';
      if (initialRepaymentRate === undefined && loan.type !== 'bullet') {
        const annualRepaymentRate = d(monthlyPayment)
          .mul(TWELVE)
          .div(principal)
          .minus(d(nominalRate));
        initialRepaymentRate = Math.max(0, toNumber(annualRepaymentRate.toDecimalPlaces(6)));
        derivedFields.initialRepaymentRate = 'derived';
      }
    }
  }

  return {
    nominalRate: nominalRate ?? 0,
    initialRepaymentRate: initialRepaymentRate ?? 0,
    monthlyPayment: monthlyPayment ?? 0,
    derivedFields,
  };
}
