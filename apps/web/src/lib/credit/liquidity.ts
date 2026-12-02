import { addMonths, d, ONE, roundCent, TWELVE, toNumber, ZERO } from './math.ts';
import type { LiquidityProfile } from './types.ts';

export interface LiquidityPoint {
  date: string;
  monthIndex: number;
  savingsBalance: number;
  investmentBalance: number;
  cumulativeContributions: number;
  cumulativeTaxPaid: number;
  usableAboveReserve: number;
}

export interface LiquidityComparisonResult {
  breakEvenPreTaxReturn: number;
  effectiveLoanRateAfterTax: number;
  netSavingsRate: number;
  netInvestmentRate: number;
  finalSavingsBalance: number;
  finalInvestmentBalance: number;
  finalUsableLiquidity: number;
  interestSavedIfRepaidImmediately: number;
  netAdvantageInvestingVsRepaying: number;
  recommendationNote: string;
  timeline: LiquidityPoint[];
}

export function calculateBreakEvenReturn(
  loanNominalRate: number,
  profile: LiquidityProfile
): { effectiveLoanRateAfterTax: number; breakEvenPreTaxReturn: number } {
  const effectiveLoanRate = profile.loanInterestTaxDeductible
    ? loanNominalRate * (1 - profile.marginalIncomeTaxRate)
    : loanNominalRate;

  const taxFactor = Math.max(0.01, 1 - profile.capitalGainsTaxRate);
  const breakEven = effectiveLoanRate / taxFactor;

  return {
    effectiveLoanRateAfterTax: toNumber(d(effectiveLoanRate).toDecimalPlaces(6)),
    breakEvenPreTaxReturn: toNumber(d(breakEven).toDecimalPlaces(6)),
  };
}

export function simulateLiquidity(params: {
  profile: LiquidityProfile;
  startDate: string;
  horizonMonths: number;
  comparisonLoanRate: number;
  lumpSumForComparison?: number;
}): LiquidityComparisonResult {
  const { profile, startDate, horizonMonths, comparisonLoanRate } = params;
  const { effectiveLoanRateAfterTax, breakEvenPreTaxReturn } = calculateBreakEvenReturn(
    comparisonLoanRate,
    profile
  );

  const netSavingsRate = profile.savingsInterestRate * (1 - profile.capitalGainsTaxRate);
  const netInvestmentRate = profile.investmentReturnRate * (1 - profile.capitalGainsTaxRate);

  let savingsBal = d(profile.availableLiquidity);
  let investBal = d(profile.availableLiquidity);
  let cumContrib = d(profile.availableLiquidity);
  let cumTax = ZERO;
  let annualGainsAccumulator = ZERO;

  const incomeByYm = new Map<string, number>();
  for (const inc of profile.oneTimeIncomes) {
    const ym = inc.date.slice(0, 7);
    incomeByYm.set(ym, (incomeByYm.get(ym) ?? 0) + inc.amount);
  }

  const timeline: LiquidityPoint[] = [];

  for (let m = 1; m <= horizonMonths; m++) {
    const date = addMonths(startDate, m, true);
    const ym = date.slice(0, 7);
    const oneTime = d(incomeByYm.get(ym) ?? 0);
    const contrib = d(profile.monthlySavings).plus(oneTime);

    if (m % 12 === 1) {
      annualGainsAccumulator = ZERO;
    }

    // Savings account (low-risk, taxed annually above allowance)
    const savGain = savingsBal.mul(d(profile.savingsInterestRate)).div(TWELVE);
    const invGain = investBal.mul(d(profile.investmentReturnRate)).div(TWELVE);

    const prevAcc = annualGainsAccumulator;
    annualGainsAccumulator = annualGainsAccumulator.plus(invGain);
    const allowance = d(profile.taxAllowanceAnnual);

    let taxableInvGain = ZERO;
    if (annualGainsAccumulator.gt(allowance)) {
      const alreadyAbove = prevAcc.gt(allowance) ? prevAcc.minus(allowance) : ZERO;
      taxableInvGain = annualGainsAccumulator.minus(allowance).minus(alreadyAbove);
    }
    const invTax = roundCent(taxableInvGain.mul(d(profile.capitalGainsTaxRate)));
    const savTax = roundCent(
      savGain.gt(0) && prevAcc.gt(allowance) ? savGain.mul(d(profile.capitalGainsTaxRate)) : ZERO
    );

    savingsBal = roundCent(savingsBal.plus(contrib).plus(savGain).minus(savTax));
    investBal = roundCent(investBal.plus(contrib).plus(invGain).minus(invTax));
    cumContrib = roundCent(cumContrib.plus(contrib));
    cumTax = roundCent(cumTax.plus(invTax));

    const usable = roundCent(
      savingsBal.gt(d(profile.minimumReserve)) ? savingsBal.minus(d(profile.minimumReserve)) : ZERO
    );

    timeline.push({
      date,
      monthIndex: m,
      savingsBalance: toNumber(savingsBal),
      investmentBalance: toNumber(investBal),
      cumulativeContributions: toNumber(cumContrib),
      cumulativeTaxPaid: toNumber(cumTax),
      usableAboveReserve: toNumber(usable),
    });
  }

  // Compare immediate repayment vs investing usable capital over horizon
  const usableInitial =
    params.lumpSumForComparison ?? Math.max(0, profile.availableLiquidity - profile.minimumReserve);
  const years = horizonMonths / 12;

  const interestSavedIfRepaidImmediately = toNumber(
    roundCent(
      d(usableInitial).mul(
        ONE.plus(d(effectiveLoanRateAfterTax).div(TWELVE)).pow(horizonMonths).minus(ONE)
      )
    )
  );
  const netInvestmentGainOnLumpSum = toNumber(
    roundCent(
      d(usableInitial).mul(ONE.plus(d(netInvestmentRate).div(TWELVE)).pow(horizonMonths).minus(ONE))
    )
  );
  const netAdvantageInvestingVsRepaying = toNumber(
    roundCent(d(netInvestmentGainOnLumpSum).minus(d(interestSavedIfRepaidImmediately)))
  );

  const recommendationNote =
    profile.investmentReturnRate > breakEvenPreTaxReturn
      ? `Bei ${years.toFixed(1).replace('.', ',')} Jahren liegt die erwartete Rendite über der Break-even-Schwelle von ${(breakEvenPreTaxReturn * 100).toFixed(2).replace('.', ',')} % (Kapitalmarktrisiko beachten; Sondertilgung liefert eine sichere Zinsersparnis).`
      : `Die sichere Zinsersparnis übersteigt die erwartete Nachsteuer-Rendite. Tilgung ist rein rechnerisch vorteilhaft, solange die Mindestreserve erhalten bleibt.`;

  return {
    breakEvenPreTaxReturn,
    effectiveLoanRateAfterTax,
    netSavingsRate: toNumber(d(netSavingsRate).toDecimalPlaces(6)),
    netInvestmentRate: toNumber(d(netInvestmentRate).toDecimalPlaces(6)),
    finalSavingsBalance: toNumber(savingsBal),
    finalInvestmentBalance: toNumber(investBal),
    finalUsableLiquidity: Math.max(0, toNumber(savingsBal) - profile.minimumReserve),
    interestSavedIfRepaidImmediately,
    netAdvantageInvestingVsRepaying,
    recommendationNote,
    timeline,
  };
}
