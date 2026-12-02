import Decimal from 'decimal.js';
import { resolveLoanParameters } from './inference.ts';
import {
  addMonths,
  compareIsoDate,
  d,
  periodInterest,
  roundCent,
  TWELVE,
  toNumber,
  toYearMonth,
  ZERO,
} from './math.ts';
import {
  type EngineSettings,
  EngineSettingsSchema,
  EVENT_TYPE_LABELS,
  type FinancingEvent,
  type FinancingProject,
  type Loan,
  type LoanScheduleResult,
  type PaymentInterval,
  type ProjectScheduleResult,
  type ProjectTimelinePoint,
  type SchedulePeriod,
  type StichtagSnapshot,
} from './types.ts';

const INTERVAL_MONTHS: Record<PaymentInterval, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

function getStartDate(loan: Loan): string {
  return (
    loan.firstPaymentDate ??
    loan.repaymentStartDate ??
    loan.disbursementDate ??
    loan.contractDate ??
    '2025-01-31'
  );
}

function isSimulatedEvent(event: FinancingEvent): boolean {
  return event.status === 'simulated';
}

export function calculateLoanSchedule(
  loan: Loan,
  settingsInput?: Partial<EngineSettings>
): LoanScheduleResult {
  const settings = EngineSettingsSchema.parse(settingsInput ?? {});
  const resolved = resolveLoanParameters(loan);

  // Paid-off loan without historical schedule: do not fabricate historical interest!
  if (loan.status === 'paid_off' && loan.historicalScheduleMode === 'summary_only') {
    return {
      loanId: loan.id,
      loanName: loan.name,
      periods: [],
      totalInterest: 0,
      totalRepayment: loan.principal,
      totalSpecialRepayment: 0,
      totalFees: loan.oneTimeFee,
      totalPayments: loan.principal + loan.oneTimeFee,
      payoffDate: loan.bankSnapshot?.date ?? null,
      remainingBalanceAtEnd: 0,
      isFullyPaidOff: true,
      insufficientPaymentWarning: false,
      derivedFields: resolved.derivedFields,
    };
  }

  const monthsStep = INTERVAL_MONTHS[loan.paymentInterval];
  const firstDate = getStartDate(loan);
  const maxPeriods = Math.ceil(settings.maxHorizonMonths / monthsStep);

  const sortedEvents = [...loan.events].sort((a, b) => compareIsoDate(a.date, b.date));
  const periods: SchedulePeriod[] = [];

  let balance = d(loan.principal);
  let currentRate = d(resolved.nominalRate);
  let currentPayment = d(resolved.monthlyPayment).mul(monthsStep);
  let cumulativeRepayment = ZERO;
  let cumulativeInterest = ZERO;
  let cumulativePayments = ZERO;
  let totalSpecialRepayment = ZERO;
  let totalFees = d(loan.oneTimeFee);
  let insufficientPaymentWarning = false;
  let simulatedPhaseActive = loan.status === 'planned';
  let bankSnapshotAppliedFlag = false;
  let bankSnapshotDeviation: LoanScheduleResult['bankSnapshotDeviation'];

  // Track which events have been applied so each event fires once
  const appliedEventIds = new Set<string>();
  const constantRepaymentBase =
    loan.type === 'constant_repayment' && loan.termMonths && loan.termMonths > 0
      ? d(loan.principal).div(Math.ceil(loan.termMonths / monthsStep))
      : null;

  for (let i = 0; i < maxPeriods; i++) {
    if (balance.lte(0)) break;

    const periodDate = i === 0 ? firstDate : addMonths(firstDate, i * monthsStep, true);
    const prevDate = i === 0 ? '0000-01-01' : addMonths(firstDate, (i - 1) * monthsStep, true);
    const periodEventLabels: string[] = [];
    let periodFees = i === 0 ? d(loan.oneTimeFee) : ZERO;
    periodFees = periodFees.plus(d(loan.recurringFee).mul(monthsStep));

    let periodSpecialRepayment = ZERO;
    let isFullRedemption = false;
    let isConsolidationOut = false;

    // Apply all events up to and including periodDate (after prevDate)
    for (const ev of sortedEvents) {
      if (appliedEventIds.has(ev.id)) continue;
      if (compareIsoDate(ev.date, periodDate) <= 0 && compareIsoDate(ev.date, prevDate) > 0) {
        appliedEventIds.add(ev.id);
        if (isSimulatedEvent(ev)) simulatedPhaseActive = true;
        periodEventLabels.push(ev.label || EVENT_TYPE_LABELS[ev.type]);

        if (ev.fees && ev.fees > 0) {
          periodFees = periodFees.plus(d(ev.fees));
        }

        switch (ev.type) {
          case 'interest_change':
          case 'prolongation':
          case 'refinancing': {
            if (ev.newNominalRate !== undefined) {
              currentRate = d(ev.newNominalRate);
            }
            if (ev.newMonthlyPayment !== undefined) {
              currentPayment = d(ev.newMonthlyPayment).mul(monthsStep);
            } else if (ev.newRepaymentRate !== undefined) {
              const ratePlusRepay = currentRate.plus(d(ev.newRepaymentRate));
              currentPayment = roundCent(
                balance.mul(ratePlusRepay).mul(monthsStep).div(TWELVE),
                settings.roundingMode
              );
            }
            if (ev.amount && ev.amount > 0) {
              // One-time redemption at refinancing/prolongation
              periodSpecialRepayment = periodSpecialRepayment.plus(d(ev.amount));
            }
            break;
          }
          case 'rate_change': {
            if (ev.newMonthlyPayment !== undefined) {
              currentPayment = d(ev.newMonthlyPayment).mul(monthsStep);
            }
            break;
          }
          case 'special_repayment':
          case 'partial_redemption': {
            if (ev.amount && ev.amount > 0) {
              periodSpecialRepayment = periodSpecialRepayment.plus(d(ev.amount));
            }
            break;
          }
          case 'full_repayment': {
            isFullRedemption = true;
            break;
          }
          case 'loan_consolidation': {
            // Structural transfer out of this loan — NOT counted as repayment/wealth creation
            isConsolidationOut = true;
            break;
          }
          default:
            break;
        }
      }
    }

    const openingBalance = balance;
    const isGracePeriod = i * monthsStep < loan.gracePeriodMonths;
    const interest = periodInterest(
      openingBalance,
      currentRate,
      periodDate,
      monthsStep,
      settings.interestConvention,
      settings.roundingMode
    );

    let regularRepayment: Decimal = ZERO;
    let isNegativeAmortization = false;

    if (isConsolidationOut) {
      // Balance transferred to consolidated loan; no repayment or extra interest fabricated
      balance = ZERO;
      periods.push({
        periodIndex: i + 1,
        date: periodDate,
        loanId: loan.id,
        openingBalance: toNumber(openingBalance),
        nominalRate: toNumber(currentRate),
        interest: 0,
        regularRepayment: 0,
        specialRepayment: 0,
        fees: toNumber(periodFees),
        totalPayment: toNumber(periodFees),
        closingBalance: 0,
        cumulativeRepayment: toNumber(cumulativeRepayment),
        cumulativeInterest: toNumber(cumulativeInterest),
        cumulativePayments: toNumber(cumulativePayments.plus(periodFees)),
        isGracePeriod: false,
        isSimulated: simulatedPhaseActive,
        isNegativeAmortization: false,
        eventLabels: periodEventLabels,
      });
      totalFees = totalFees.plus(periodFees);
      cumulativePayments = cumulativePayments.plus(periodFees);
      break;
    }

    if (isGracePeriod) {
      regularRepayment = ZERO;
    } else if (loan.type === 'bullet') {
      const isFinalTerm = loan.termMonths ? (i + 1) * monthsStep >= loan.termMonths : false;
      regularRepayment = isFinalTerm ? openingBalance : ZERO;
    } else if (
      loan.balloonPayment !== undefined &&
      loan.balloonPayment > 0 &&
      loan.termMonths &&
      (i + 1) * monthsStep >= loan.termMonths
    ) {
      // Final period of a balloon financing: regular rate plus the outstanding Schlussrate
      regularRepayment = openingBalance;
    } else if (loan.type === 'constant_repayment' && constantRepaymentBase) {
      regularRepayment = Decimal.min(
        openingBalance,
        roundCent(constantRepaymentBase, settings.roundingMode)
      );
    } else {
      const rawRepayment = currentPayment.minus(interest);
      if (rawRepayment.lt(0)) {
        insufficientPaymentWarning = true;
        if (loan.allowNegativeAmortization) {
          regularRepayment = rawRepayment;
          isNegativeAmortization = true;
        } else {
          regularRepayment = ZERO;
        }
      } else {
        regularRepayment = Decimal.min(openingBalance, rawRepayment);
      }
    }

    const balanceAfterRegular = openingBalance.minus(regularRepayment);

    if (isFullRedemption) {
      periodSpecialRepayment = balanceAfterRegular;
    } else if (periodSpecialRepayment.gt(balanceAfterRegular)) {
      periodSpecialRepayment = balanceAfterRegular;
    }

    let closingBalance = roundCent(
      balanceAfterRegular.minus(periodSpecialRepayment),
      settings.roundingMode
    );
    if (closingBalance.lt(0)) {
      closingBalance = ZERO;
    }

    // Apply bank balance snapshot override if this period reaches or passes snapshot date
    let snapshotAppliedHere = false;
    let snapshotDiffHere: number | undefined;
    if (
      loan.bankSnapshot &&
      !bankSnapshotAppliedFlag &&
      compareIsoDate(periodDate, loan.bankSnapshot.date) >= 0
    ) {
      bankSnapshotAppliedFlag = true;
      const modeled = closingBalance;
      const bankBal = d(loan.bankSnapshot.balance);
      const diff = roundCent(bankBal.minus(modeled), settings.roundingMode);
      bankSnapshotDeviation = {
        date: loan.bankSnapshot.date,
        modeledBalance: toNumber(modeled),
        bankBalance: toNumber(bankBal),
        difference: toNumber(diff),
      };
      closingBalance = bankBal;
      snapshotAppliedHere = true;
      snapshotDiffHere = toNumber(diff);
      periodEventLabels.push('Bank-Restschuld bestätigt');
    }

    const effectiveInterest = isGracePeriod && !loan.payInterestDuringGrace ? ZERO : interest;
    if (isGracePeriod && !loan.payInterestDuringGrace) {
      // Capitalize unpaid grace-period interest
      closingBalance = roundCent(closingBalance.plus(interest), settings.roundingMode);
    }

    const periodTotalPayment = roundCent(
      effectiveInterest.plus(regularRepayment).plus(periodSpecialRepayment).plus(periodFees),
      settings.roundingMode
    );

    cumulativeInterest = roundCent(
      cumulativeInterest.plus(effectiveInterest),
      settings.roundingMode
    );
    cumulativeRepayment = roundCent(
      cumulativeRepayment.plus(regularRepayment).plus(periodSpecialRepayment),
      settings.roundingMode
    );
    totalSpecialRepayment = roundCent(
      totalSpecialRepayment.plus(periodSpecialRepayment),
      settings.roundingMode
    );
    totalFees = roundCent(totalFees.plus(periodFees), settings.roundingMode);
    cumulativePayments = roundCent(
      cumulativePayments.plus(periodTotalPayment),
      settings.roundingMode
    );

    periods.push({
      periodIndex: i + 1,
      date: periodDate,
      loanId: loan.id,
      openingBalance: toNumber(openingBalance),
      nominalRate: toNumber(currentRate),
      interest: toNumber(effectiveInterest),
      regularRepayment: toNumber(regularRepayment),
      specialRepayment: toNumber(periodSpecialRepayment),
      fees: toNumber(periodFees),
      totalPayment: toNumber(periodTotalPayment),
      closingBalance: toNumber(closingBalance),
      cumulativeRepayment: toNumber(cumulativeRepayment),
      cumulativeInterest: toNumber(cumulativeInterest),
      cumulativePayments: toNumber(cumulativePayments),
      isGracePeriod,
      isSimulated: simulatedPhaseActive,
      isNegativeAmortization,
      bankSnapshotApplied: snapshotAppliedHere || undefined,
      bankSnapshotDeviation: snapshotDiffHere,
      eventLabels: periodEventLabels,
    });

    balance = closingBalance;

    // Avoid infinite loop if rate >= payment and no future events can resolve it
    if (
      regularRepayment.lte(0) &&
      periodSpecialRepayment.lte(0) &&
      !isGracePeriod &&
      appliedEventIds.size >= sortedEvents.length &&
      i >= 120
    ) {
      insufficientPaymentWarning = true;
      break;
    }
  }

  const lastPeriod = periods[periods.length - 1];
  const remainingBalanceAtEnd = lastPeriod ? lastPeriod.closingBalance : loan.principal;
  const isFullyPaidOff = remainingBalanceAtEnd <= 0.005;

  return {
    loanId: loan.id,
    loanName: loan.name,
    periods,
    totalInterest: toNumber(cumulativeInterest),
    totalRepayment: toNumber(cumulativeRepayment),
    totalSpecialRepayment: toNumber(totalSpecialRepayment),
    totalFees: toNumber(totalFees),
    totalPayments: toNumber(cumulativePayments),
    payoffDate: isFullyPaidOff && lastPeriod ? lastPeriod.date : null,
    remainingBalanceAtEnd,
    isFullyPaidOff,
    insufficientPaymentWarning,
    bankSnapshotDeviation,
    derivedFields: resolved.derivedFields,
  };
}

export function calculateProjectSchedule(
  project: FinancingProject,
  settingsInput?: Partial<EngineSettings>
): ProjectScheduleResult {
  const settings = EngineSettingsSchema.parse(settingsInput ?? {});
  const loanResults: Record<string, LoanScheduleResult> = {};

  for (const loan of project.loans) {
    loanResults[loan.id] = calculateLoanSchedule(loan, settings);
  }

  // Collect all unique YYYY-MM buckets across all loan periods
  const monthBuckets = new Map<string, { date: string; periods: SchedulePeriod[] }>();
  for (const res of Object.values(loanResults)) {
    for (const p of res.periods) {
      const ym = toYearMonth(p.date);
      const existing = monthBuckets.get(ym);
      if (existing) {
        existing.periods.push(p);
        if (compareIsoDate(p.date, existing.date) > 0) {
          existing.date = p.date;
        }
      } else {
        monthBuckets.set(ym, { date: p.date, periods: [p] });
      }
    }
  }

  const sortedYearMonths = [...monthBuckets.keys()].sort();
  const paidOffSummaryPrincipal = project.loans
    .filter((l) => l.status === 'paid_off' && l.historicalScheduleMode === 'summary_only')
    .reduce((sum, l) => sum + l.principal, 0);

  const lastKnownBalance: Record<string, number> = {};
  const lastKnownRate: Record<string, number> = {};
  for (const loan of project.loans) {
    lastKnownBalance[loan.id] =
      loan.status === 'paid_off' && loan.historicalScheduleMode === 'summary_only'
        ? 0
        : loan.principal;
    lastKnownRate[loan.id] = loan.nominalRate ?? 0;
  }

  let cumRepayment = d(paidOffSummaryPrincipal);
  let cumInterest = ZERO;
  let cumPayments = d(paidOffSummaryPrincipal);

  const timeline: ProjectTimelinePoint[] = [];

  for (const ym of sortedYearMonths) {
    const bucket = monthBuckets.get(ym);
    if (!bucket) continue;

    let monthlyPayment = ZERO;
    let monthlyInterest = ZERO;
    let monthlyRepayment = ZERO;
    let specialRepayment = ZERO;
    let fees = ZERO;
    let isSimulated = false;

    for (const p of bucket.periods) {
      lastKnownBalance[p.loanId] = p.closingBalance;
      lastKnownRate[p.loanId] = p.nominalRate;
      monthlyPayment = monthlyPayment.plus(d(p.totalPayment));
      monthlyInterest = monthlyInterest.plus(d(p.interest));
      monthlyRepayment = monthlyRepayment.plus(d(p.regularRepayment));
      specialRepayment = specialRepayment.plus(d(p.specialRepayment));
      fees = fees.plus(d(p.fees));
      if (p.isSimulated) isSimulated = true;
    }

    cumRepayment = roundCent(cumRepayment.plus(monthlyRepayment).plus(specialRepayment));
    cumInterest = roundCent(cumInterest.plus(monthlyInterest));
    cumPayments = roundCent(cumPayments.plus(monthlyPayment));

    let totalBalance = ZERO;
    let weightedRateNumerator = ZERO;
    let activeLoanCount = 0;
    const loanBalances: Record<string, number> = {};

    for (const loan of project.loans) {
      const bal = d(lastKnownBalance[loan.id] ?? 0);
      loanBalances[loan.id] = toNumber(bal);
      if (bal.gt(0.005)) {
        activeLoanCount += 1;
        totalBalance = totalBalance.plus(bal);
        weightedRateNumerator = weightedRateNumerator.plus(bal.mul(d(lastKnownRate[loan.id] ?? 0)));
      }
    }

    const weightedNominalRate = totalBalance.gt(0)
      ? toNumber(weightedRateNumerator.div(totalBalance).toDecimalPlaces(6))
      : 0;

    timeline.push({
      date: bucket.date,
      totalBalance: toNumber(roundCent(totalBalance)),
      totalMonthlyPayment: toNumber(roundCent(monthlyPayment)),
      monthlyInterest: toNumber(roundCent(monthlyInterest)),
      monthlyRepayment: toNumber(roundCent(monthlyRepayment)),
      specialRepayment: toNumber(roundCent(specialRepayment)),
      fees: toNumber(roundCent(fees)),
      cumulativeRepayment: toNumber(cumRepayment),
      cumulativeInterest: toNumber(cumInterest),
      cumulativePayments: toNumber(cumPayments),
      weightedNominalRate,
      activeLoanCount,
      loanBalances,
      isSimulated,
    });
  }

  const totalOriginalPrincipal = project.loans.reduce((s, l) => s + l.principal, 0);
  const totalInterest = Object.values(loanResults).reduce((s, r) => s + r.totalInterest, 0);
  const totalRepayment = Object.values(loanResults).reduce((s, r) => s + r.totalRepayment, 0);
  const totalFees = Object.values(loanResults).reduce((s, r) => s + r.totalFees, 0);
  const totalPayments = Object.values(loanResults).reduce((s, r) => s + r.totalPayments, 0);

  const allPaidOff = Object.values(loanResults).every((r) => r.isFullyPaidOff);
  const payoffDates = Object.values(loanResults)
    .map((r) => r.payoffDate)
    .filter((dt): dt is string => dt !== null)
    .sort(compareIsoDate);
  const payoffDate =
    allPaidOff && payoffDates.length > 0 ? (payoffDates[payoffDates.length - 1] ?? null) : null;

  const allEvents: Array<FinancingEvent & { loanId: string; loanName: string }> = [];
  for (const loan of project.loans) {
    if (loan.fixedRateEndDate) {
      allEvents.push({
        id: `${loan.id}-fixed-end`,
        type: 'fixed_rate_end',
        date: loan.fixedRateEndDate,
        status: 'confirmed',
        label: `${loan.name}: Zinsbindungsende`,
        loanId: loan.id,
        loanName: loan.name,
      });
    }
    for (const ev of loan.events) {
      allEvents.push({
        ...ev,
        loanId: loan.id,
        loanName: loan.name,
      });
    }
  }
  allEvents.sort((a, b) => compareIsoDate(a.date, b.date));

  return {
    projectId: project.id,
    loanResults,
    timeline,
    totalOriginalPrincipal: toNumber(roundCent(d(totalOriginalPrincipal))),
    totalInterest: toNumber(roundCent(d(totalInterest))),
    totalRepayment: toNumber(roundCent(d(totalRepayment))),
    totalFees: toNumber(roundCent(d(totalFees))),
    totalPayments: toNumber(roundCent(d(totalPayments))),
    payoffDate,
    allEvents,
  };
}

export function getStichtagSnapshot(
  project: FinancingProject,
  schedule: ProjectScheduleResult,
  stichtagIso: string
): StichtagSnapshot {
  const activeLoans: StichtagSnapshot['activeLoans'] = [];
  let remainingBalance = ZERO;
  let paidInterestToDate = ZERO;
  let futureInterest = ZERO;
  let monthlyPayment = ZERO;
  let monthlyInterest = ZERO;
  let monthlyRepayment = ZERO;
  let weightedNumerator = ZERO;

  for (const loan of project.loans) {
    const res = schedule.loanResults[loan.id];
    if (!res) continue;

    if (loan.status === 'paid_off' && loan.historicalScheduleMode === 'summary_only') {
      activeLoans.push({
        loanId: loan.id,
        name: loan.name,
        balance: 0,
        nominalRate: 0,
        monthlyPayment: 0,
        monthlyInterest: 0,
        monthlyRepayment: 0,
        status: 'paid_off',
        isSimulated: false,
      });
      continue;
    }

    // Find last period <= stichtagIso
    let lastPeriod: SchedulePeriod | undefined;
    for (const p of res.periods) {
      if (compareIsoDate(p.date, stichtagIso) <= 0) {
        lastPeriod = p;
      } else {
        break;
      }
    }

    const nextPeriod = res.periods.find((p) => compareIsoDate(p.date, stichtagIso) > 0);
    const bal = lastPeriod ? lastPeriod.closingBalance : loan.principal;
    const paidInt = lastPeriod ? lastPeriod.cumulativeInterest : 0;
    const futInt = Math.max(0, res.totalInterest - paidInt);

    const refPeriod = nextPeriod ?? lastPeriod;
    const isPaid = bal <= 0.005;
    const curRate = isPaid ? 0 : (refPeriod?.nominalRate ?? loan.nominalRate ?? 0);
    const curPay = isPaid ? 0 : (refPeriod?.totalPayment ?? loan.monthlyPayment ?? 0);
    const curInt = isPaid ? 0 : toNumber(roundCent(d(bal).mul(d(curRate)).div(TWELVE)));
    const curRepay = isPaid ? 0 : Math.max(0, toNumber(roundCent(d(curPay).minus(d(curInt)))));

    remainingBalance = remainingBalance.plus(d(bal));
    paidInterestToDate = paidInterestToDate.plus(d(paidInt));
    futureInterest = futureInterest.plus(d(futInt));
    monthlyPayment = monthlyPayment.plus(d(curPay));
    monthlyInterest = monthlyInterest.plus(d(curInt));
    monthlyRepayment = monthlyRepayment.plus(d(curRepay));
    weightedNumerator = weightedNumerator.plus(d(bal).mul(d(curRate)));

    activeLoans.push({
      loanId: loan.id,
      name: loan.name,
      balance: toNumber(roundCent(d(bal))),
      nominalRate: curRate,
      monthlyPayment: toNumber(roundCent(d(curPay))),
      monthlyInterest: curInt,
      monthlyRepayment: curRepay,
      status: isPaid ? 'paid_off' : loan.status,
      fixedRateEndDate: loan.fixedRateEndDate,
      isSimulated: Boolean(refPeriod?.isSimulated),
    });
  }

  const remainingNum = toNumber(roundCent(remainingBalance));
  const repaidCapital = toNumber(
    roundCent(d(schedule.totalOriginalPrincipal).minus(remainingBalance))
  );
  const weightedNominalRate = remainingBalance.gt(0)
    ? toNumber(weightedNumerator.div(remainingBalance).toDecimalPlaces(6))
    : 0;

  const nextEvent =
    schedule.allEvents.find((ev) => compareIsoDate(ev.date, stichtagIso) > 0) ?? null;

  // Next fixed rate end with projected balance at that date
  let nextFixedRateEnd: StichtagSnapshot['nextFixedRateEnd'] = null;
  const fixedEndCandidates = project.loans
    .filter((l) => l.fixedRateEndDate && compareIsoDate(l.fixedRateEndDate, stichtagIso) > 0)
    .sort((a, b) => compareIsoDate(a.fixedRateEndDate ?? '', b.fixedRateEndDate ?? ''));

  const firstFixed = fixedEndCandidates[0];
  if (firstFixed && firstFixed.fixedRateEndDate) {
    const res = schedule.loanResults[firstFixed.id];
    const atEnd = res?.periods.filter(
      (p) => compareIsoDate(p.date, firstFixed.fixedRateEndDate ?? '') <= 0
    );
    const balAtDate =
      atEnd && atEnd.length > 0
        ? (atEnd[atEnd.length - 1]?.closingBalance ?? 0)
        : firstFixed.principal;
    nextFixedRateEnd = {
      loanId: firstFixed.id,
      loanName: firstFixed.name,
      date: firstFixed.fixedRateEndDate,
      balanceAtDate: balAtDate,
    };
  }

  return {
    date: stichtagIso,
    totalOriginalPrincipal: schedule.totalOriginalPrincipal,
    remainingBalance: remainingNum,
    repaidCapital,
    paidInterestToDate: toNumber(roundCent(paidInterestToDate)),
    futureInterest: toNumber(roundCent(futureInterest)),
    monthlyPayment: toNumber(roundCent(monthlyPayment)),
    monthlyInterest: toNumber(roundCent(monthlyInterest)),
    monthlyRepayment: toNumber(roundCent(monthlyRepayment)),
    weightedNominalRate,
    activeLoans,
    nextEvent,
    nextFixedRateEnd,
    payoffDate: schedule.payoffDate,
  };
}
