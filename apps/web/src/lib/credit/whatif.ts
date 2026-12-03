import { resolveLoanParameters } from './inference.ts';
import {
  addMonths,
  compareIsoDate,
  d,
  daysInMonth,
  formatIsoDate,
  monthsBetween,
  parseIsoDate,
  roundCent,
  toNumber,
  ZERO,
} from './math.ts';
import { calculateLoanSchedule } from './schedule.ts';
import type {
  EngineSettings,
  FinancingEvent,
  Loan,
  LoanScheduleResult,
  Scenario,
} from './types.ts';

/**
 * Was-wäre-wenn für ein einzelnes Darlehen: Sondertilgungen und vorübergehende
 * Ratenänderungen, jeweils unter mehreren angenommenen Anschlusszinsen.
 * Verändert das Darlehen nicht; alle Änderungen entstehen als simulierte Ereignisse.
 */
export interface WhatIfChanges {
  oneTime?: { date: string; amount: number };
  /** Jährliche Sondertilgung jeweils zum 31.12. der Jahre `fromYear` bis `toYear` */
  annual?: { amount: number; fromYear: number; toYear: number };
  /** Rate ab `from` für `months` Monate auf `monthlyPayment` setzen (0 = aussetzen) */
  paymentChange?: { from: string; months: number; monthlyPayment: number };
}

export interface WhatIfOutcome {
  /** Zinsen nach dem Startdatum bis zur vollständigen Tilgung bzw. bis zum Rechenhorizont */
  interest: number;
  payoffDate: string | null;
  /** Restschuld am Ende des Rechenhorizonts, falls nicht getilgt */
  remainingBalance: number;
  yearlyInterest: Map<number, number>;
}

export interface WhatIfRateResult {
  followUpRate: number;
  base: WhatIfOutcome;
  changed: WhatIfOutcome;
  interestDelta: number;
  /** Positiv = früher getilgt; null, wenn eine Variante nicht getilgt wird */
  monthsEarlier: number | null;
}

export interface SpecialRepaymentRightIssue {
  year: number;
  amount: number;
  /** null = kein Sondertilgungsrecht hinterlegt */
  limit: number | null;
}

export interface WhatIfResult {
  start: string;
  fixedRateEndDate: string | null;
  /** false: kein Zinsbindungsende und keine angenommenen Anschlusszinsen nach dem Start */
  followUpRateApplies: boolean;
  /** Bis zum Zinsbindungsende hängt nichts vom Anschlusszins ab */
  untilFixedEnd: {
    interestBase: number;
    interestChanged: number;
    balanceBase: number;
    balanceChanged: number;
  } | null;
  rates: WhatIfRateResult[];
  /** Tatsächlich geleistete zusätzliche Sondertilgung (gedeckelt durch die Restschuld) */
  extraSpecialRepayment: number;
  rightIssues: SpecialRepaymentRightIssue[];
  /** Zinsen im Monat der Ratenänderung im Basisverlauf, falls eine Ratenänderung gesetzt ist */
  interestAtPaymentChange: number | null;
  paymentChangeBelowInterest: boolean;
}

const RATE_SETTING_TYPES = new Set<FinancingEvent['type']>([
  'interest_change',
  'prolongation',
  'refinancing',
]);

function nextDay(iso: string): string {
  const { year, month, day } = parseIsoDate(iso);
  if (day < daysInMonth(year, month)) return formatIsoDate(year, month, day + 1);
  return addMonths(formatIsoDate(year, month, 1), 1);
}

function formatRateDe(rate: number): string {
  return `${(rate * 100).toFixed(2).replace('.', ',')} %`;
}

/**
 * Ersetzt alle angenommenen (simulierten) Zinssätze nach `start` durch `rate`.
 * Endet eine Zinsbindung nach `start` ohne eingetragenen Anschluss, gilt `rate` ab dem Folgetag.
 * Bestätigte und geplante Ereignisse bleiben unverändert.
 */
export function withFollowUpRate(loan: Loan, start: string, rate: number): Loan {
  const events = loan.events.map((ev) =>
    ev.status === 'simulated' &&
    ev.newNominalRate !== undefined &&
    compareIsoDate(ev.date, start) > 0
      ? { ...ev, newNominalRate: rate, label: `Anschluss (${formatRateDe(rate)})` }
      : ev
  );

  const fixedEnd = loan.fixedRateEndDate;
  if (fixedEnd && compareIsoDate(fixedEnd, start) >= 0) {
    const hasFollowUp = events.some(
      (ev) =>
        RATE_SETTING_TYPES.has(ev.type) &&
        ev.newNominalRate !== undefined &&
        compareIsoDate(ev.date, fixedEnd) >= 0
    );
    if (!hasFollowUp) {
      events.push({
        id: 'wi-anschluss',
        type: 'interest_change',
        date: nextDay(fixedEnd),
        status: 'simulated',
        label: `Anschluss (${formatRateDe(rate)})`,
        newNominalRate: rate,
      });
    }
  }

  return { ...loan, events };
}

function hasFollowUpAssumption(loan: Loan, start: string): boolean {
  if (loan.fixedRateEndDate && compareIsoDate(loan.fixedRateEndDate, start) >= 0) return true;
  return loan.events.some(
    (ev) =>
      ev.status === 'simulated' &&
      ev.newNominalRate !== undefined &&
      compareIsoDate(ev.date, start) > 0
  );
}

/** Monatsrate, die laut Darlehen und Ereignissen am Datum gilt */
function paymentInEffectAt(loan: Loan, date: string): number {
  let payment = resolveLoanParameters(loan).monthlyPayment;
  const sorted = [...loan.events].sort((a, b) => compareIsoDate(a.date, b.date));
  for (const ev of sorted) {
    if (compareIsoDate(ev.date, date) > 0) break;
    if (ev.newMonthlyPayment !== undefined) payment = ev.newMonthlyPayment;
  }
  return payment;
}

export function buildWhatIfEvents(loan: Loan, changes: WhatIfChanges): FinancingEvent[] {
  const events: FinancingEvent[] = [];

  if (changes.oneTime && changes.oneTime.amount > 0) {
    events.push({
      id: 'wi-sonder-einmalig',
      type: 'special_repayment',
      date: changes.oneTime.date,
      status: 'simulated',
      label: 'Sondertilgung (Was wäre wenn)',
      amount: changes.oneTime.amount,
    });
  }

  if (changes.annual && changes.annual.amount > 0) {
    for (let year = changes.annual.fromYear; year <= changes.annual.toYear; year++) {
      events.push({
        id: `wi-sonder-${year}`,
        type: 'special_repayment',
        date: `${year}-12-31`,
        status: 'simulated',
        label: 'Jährliche Sondertilgung (Was wäre wenn)',
        amount: changes.annual.amount,
      });
    }
  }

  const pc = changes.paymentChange;
  if (pc && pc.months > 0) {
    const end = addMonths(pc.from, pc.months);
    events.push(
      {
        id: 'wi-rate-start',
        type: 'rate_change',
        date: pc.from,
        status: 'simulated',
        label:
          pc.monthlyPayment > 0
            ? 'Rate geändert (Was wäre wenn)'
            : 'Rate ausgesetzt (Was wäre wenn)',
        newMonthlyPayment: pc.monthlyPayment,
      },
      {
        id: 'wi-rate-ende',
        type: 'rate_change',
        date: end,
        status: 'simulated',
        label: 'Rate wie vorher',
        newMonthlyPayment: paymentInEffectAt(loan, end),
      }
    );
  }

  return events;
}

function outcome(result: LoanScheduleResult, start: string): WhatIfOutcome {
  let interest = ZERO;
  const yearlyInterest = new Map<number, number>();
  for (const p of result.periods) {
    if (compareIsoDate(p.date, start) <= 0) continue;
    interest = interest.plus(d(p.interest));
    const year = Number(p.date.slice(0, 4));
    yearlyInterest.set(
      year,
      toNumber(roundCent(d(yearlyInterest.get(year) ?? 0).plus(d(p.interest))))
    );
  }
  return {
    interest: toNumber(roundCent(interest)),
    payoffDate: result.payoffDate,
    remainingBalance: result.isFullyPaidOff ? 0 : result.remainingBalanceAtEnd,
    yearlyInterest,
  };
}

function sumUntil(result: LoanScheduleResult, start: string, end: string) {
  let interest = ZERO;
  let balance: number | null = null;
  for (const p of result.periods) {
    if (compareIsoDate(p.date, end) > 0) break;
    balance = p.closingBalance;
    if (compareIsoDate(p.date, start) > 0) interest = interest.plus(d(p.interest));
  }
  return { interest: toNumber(roundCent(interest)), balance: balance ?? 0 };
}

/**
 * Prüft neue Sondertilgungen vor Zinsbindungsende gegen das Sondertilgungsrecht
 * (je Kalenderjahr, einschließlich bereits eingetragener Sondertilgungen).
 */
export function checkSpecialRepaymentRight(
  loan: Loan,
  newEvents: FinancingEvent[]
): SpecialRepaymentRightIssue[] {
  const fixedEnd = loan.fixedRateEndDate;
  const isRestricted = (ev: FinancingEvent) =>
    ev.type === 'special_repayment' &&
    (ev.amount ?? 0) > 0 &&
    (!fixedEnd || compareIsoDate(ev.date, fixedEnd) <= 0);

  const newYears = new Set(newEvents.filter(isRestricted).map((ev) => Number(ev.date.slice(0, 4))));
  if (newYears.size === 0) return [];

  const right = loan.specialRepaymentRight;
  const limits: number[] = [];
  if (right.enabled && right.maxAnnualAmount !== undefined) limits.push(right.maxAnnualAmount);
  if (right.enabled && right.maxAnnualPercent !== undefined) {
    limits.push(toNumber(roundCent(d(loan.principal).mul(d(right.maxAnnualPercent)))));
  }
  // Recht ohne Obergrenze: nichts zu prüfen
  if (right.enabled && limits.length === 0) return [];
  const limit = right.enabled ? Math.min(...limits) : null;

  const issues: SpecialRepaymentRightIssue[] = [];
  for (const year of [...newYears].sort()) {
    const amount = [...loan.events, ...newEvents]
      .filter((ev) => isRestricted(ev) && Number(ev.date.slice(0, 4)) === year)
      .reduce((sum, ev) => sum + (ev.amount ?? 0), 0);
    if (limit === null || amount > limit + 0.005) issues.push({ year, amount, limit });
  }
  return issues;
}

export function simulateWhatIf(params: {
  loan: Loan;
  start: string;
  followUpRates: number[];
  changes: WhatIfChanges;
  settings?: Partial<EngineSettings>;
}): WhatIfResult {
  const { loan, start, followUpRates, changes, settings } = params;
  const newEvents = buildWhatIfEvents(loan, changes);

  const runs = followUpRates.map((rate) => {
    const baseLoan = withFollowUpRate(loan, start, rate);
    const changedLoan = { ...baseLoan, events: [...baseLoan.events, ...newEvents] };
    return {
      rate,
      baseRes: calculateLoanSchedule(baseLoan, settings),
      changedRes: calculateLoanSchedule(changedLoan, settings),
    };
  });

  const rates: WhatIfRateResult[] = runs.map(({ rate, baseRes, changedRes }) => {
    const base = outcome(baseRes, start);
    const changed = outcome(changedRes, start);
    return {
      followUpRate: rate,
      base,
      changed,
      interestDelta: toNumber(roundCent(d(changed.interest).minus(d(base.interest)))),
      monthsEarlier:
        base.payoffDate && changed.payoffDate
          ? monthsBetween(changed.payoffDate, base.payoffDate)
          : null,
    };
  });

  // Bis zum Zinsbindungsende sind alle Läufe gleich; der erste genügt.
  const first = runs[0];
  const fixedEnd = loan.fixedRateEndDate ?? null;
  let untilFixedEnd: WhatIfResult['untilFixedEnd'] = null;
  if (first && fixedEnd && compareIsoDate(fixedEnd, start) > 0) {
    const b = sumUntil(first.baseRes, start, fixedEnd);
    const c = sumUntil(first.changedRes, start, fixedEnd);
    untilFixedEnd = {
      interestBase: b.interest,
      interestChanged: c.interest,
      balanceBase: b.balance,
      balanceChanged: c.balance,
    };
  }

  let interestAtPaymentChange: number | null = null;
  let paymentChangeBelowInterest = false;
  const pc = changes.paymentChange;
  if (first && pc && pc.months > 0) {
    const period = first.baseRes.periods.find((p) => compareIsoDate(p.date, pc.from) >= 0);
    if (period) {
      interestAtPaymentChange = period.interest;
      paymentChangeBelowInterest = pc.monthlyPayment < period.interest;
    }
  }

  return {
    start,
    fixedRateEndDate: fixedEnd,
    followUpRateApplies: hasFollowUpAssumption(loan, start),
    untilFixedEnd,
    rates,
    extraSpecialRepayment: first
      ? toNumber(
          roundCent(
            d(first.changedRes.totalSpecialRepayment).minus(d(first.baseRes.totalSpecialRepayment))
          )
        )
      : 0,
    rightIssues: checkSpecialRepaymentRight(loan, newEvents),
    interestAtPaymentChange,
    paymentChangeBelowInterest,
  };
}

/**
 * Szenario aus einer Was-wäre-wenn-Rechnung. Ersetzt die simulierten Ereignisse des
 * Darlehens durch die angenommenen Anschlusszinsen plus die neuen Änderungen.
 */
export function buildWhatIfScenario(params: {
  loan: Loan;
  start: string;
  followUpRate: number;
  changes: WhatIfChanges;
  id: string;
  name: string;
  description: string;
  createdAt: string;
}): Scenario {
  const { loan, start, followUpRate, changes } = params;
  const baseLoan = withFollowUpRate(loan, start, followUpRate);
  const extraEvents = [...baseLoan.events, ...buildWhatIfEvents(loan, changes)]
    .filter((ev) => ev.status === 'simulated')
    .map((ev) => ({ ...ev, id: `${params.id}-${ev.id}` }));
  return {
    id: params.id,
    name: params.name,
    description: params.description,
    color: '#087e70',
    isBaseline: false,
    loanOverrides: [{ loanId: loan.id, replaceSimulatedEvents: true, extraEvents }],
    createdAt: params.createdAt,
  };
}
