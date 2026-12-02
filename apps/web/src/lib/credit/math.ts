import Decimal from 'decimal.js';
import type { InterestConvention, RoundingMode } from './types.ts';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export const ZERO = new Decimal(0);
export const ONE = new Decimal(1);
export const TWELVE = new Decimal(12);

export function d(value: number | string | Decimal): Decimal {
  return value instanceof Decimal ? value : new Decimal(value);
}

export function roundCent(value: Decimal, mode: RoundingMode = 'half_up'): Decimal {
  const rm = mode === 'half_even' ? Decimal.ROUND_HALF_EVEN : Decimal.ROUND_HALF_UP;
  return value.toDecimalPlaces(2, rm);
}

export function toNumber(value: Decimal): number {
  return value.toNumber();
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1] ?? 30;
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  const [y, m, day] = iso.split('-').map(Number);
  return { year: y ?? 2020, month: m ?? 1, day: day ?? 1 };
}

export function formatIsoDate(year: number, month: number, day: number): string {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function toYearMonth(iso: string): string {
  return iso.slice(0, 7);
}

export function compareIsoDate(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function addMonths(iso: string, months: number, keepEndOfMonth = false): string {
  const { year, month, day } = parseIsoDate(iso);
  const totalMonths = year * 12 + (month - 1) + months;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = (totalMonths % 12) + 1;
  const maxDay = daysInMonth(newYear, newMonth);
  const wasEndOfMonth = day === daysInMonth(year, month);
  const newDay = keepEndOfMonth && wasEndOfMonth ? maxDay : Math.min(day, maxDay);
  return formatIsoDate(newYear, newMonth, newDay);
}

export function monthsBetween(startIso: string, endIso: string): number {
  const a = parseIsoDate(startIso);
  const b = parseIsoDate(endIso);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

export function periodInterest(
  openingBalance: Decimal,
  annualNominalRate: Decimal,
  periodDateIso: string,
  monthsPerPeriod = 1,
  convention: InterestConvention = 'monthly_12',
  roundingMode: RoundingMode = 'half_up'
): Decimal {
  if (openingBalance.lte(0) || annualNominalRate.lte(0)) {
    return ZERO;
  }

  let rawInterest: Decimal;
  if (convention === 'act_360') {
    const { year, month } = parseIsoDate(periodDateIso);
    let totalDays = 0;
    for (let i = 0; i < monthsPerPeriod; i++) {
      const mIndex = month - 1 + i;
      const y = year + Math.floor(mIndex / 12);
      const m = (mIndex % 12) + 1;
      totalDays += daysInMonth(y, m);
    }
    rawInterest = openingBalance.mul(annualNominalRate).mul(totalDays).div(360);
  } else {
    // monthly_12 and thirty_360 yield identical factor (monthsPerPeriod / 12) for full monthly intervals
    rawInterest = openingBalance.mul(annualNominalRate).mul(monthsPerPeriod).div(TWELVE);
  }

  return roundCent(rawInterest, roundingMode);
}

export function annuityPaymentForTerm(
  principal: Decimal,
  annualNominalRate: Decimal,
  termMonths: number,
  roundingMode: RoundingMode = 'half_up',
  balloon: Decimal = ZERO
): Decimal {
  if (principal.lte(0) || termMonths <= 0) return ZERO;
  if (annualNominalRate.lte(0)) {
    return roundCent(principal.minus(balloon).div(termMonths), roundingMode);
  }
  const r = annualNominalRate.div(TWELVE);
  const factor = ONE.plus(r).pow(termMonths);
  // Annuity that leaves `balloon` outstanding after the last regular payment
  const payment = principal.mul(factor).minus(balloon).mul(r).div(factor.minus(ONE));
  return roundCent(payment, roundingMode);
}
