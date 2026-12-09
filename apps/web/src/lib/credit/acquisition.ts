import Decimal from 'decimal.js';
import { addMonths, d, ONE, roundCent, TWELVE, toNumber, ZERO } from './math.ts';
import { calculateLoanSchedule } from './schedule.ts';
import {
  ACQUISITION_VARIANT_LABELS,
  type AcquisitionComparison,
  type AcquisitionVariantKind,
  type LiquidityProfile,
  type Loan,
  type LoanScheduleResult,
  LoanSchema,
  type RoundingMode,
} from './types.ts';

/**
 * Vergleichsrechner Kauf / Finanzierung / Leasing.
 *
 * Alle Varianten werden über denselben Betrachtungszeitraum H (= Leasinglaufzeit)
 * bewertet. Pro Monat t = 0 … H entsteht ein Netto-Zahlungsstrom
 *   c(t) = Bruttozahlung − erstattete Vorsteuer − Steuerersparnis aus Betriebsausgaben,
 * am Ende zusätzlich − Fahrzeugwert + Umsatzsteuer/Ertragsteuer auf den (fiktiven) Verkauf
 * + Restschuld. Die Gesamtkosten sind der Endwert dieser Zahlungen, aufgezinst mit dem
 * Kalkulationszins m: Σ c(t)·(1 + m/12)^(H − t). Wer früher oder mehr zahlt, verliert
 * entsprechend Zinsen – das macht Varianten mit unterschiedlichem Zahlungsprofil vergleichbar.
 */

export interface LeaseSettlement {
  drivenKm: number;
  contractedKm: number;
  excessKm: number;
  shortfallKm: number;
  /** + Nachzahlung, − Erstattung */
  kmAmount: number;
  /** Restwertleasing: + Nachzahlung, − Erstattung (Mehrerlösanteil) */
  residualDifference: number;
  damages: number;
  purchaseOption: number;
  total: number;
}

export interface AcquisitionVariantResult {
  kind: AcquisitionVariantKind;
  label: string;
  /** Zahlungen bei Übernahme (Kaufpreis, Anzahlung, Sonderzahlung, Gebühren) */
  upfront: number;
  /** Laufende Kredit- bzw. Leasingraten */
  regularPayments: number;
  /** Schlussrate, Kaufoption, Leasing-Schlussabrechnung */
  endPayments: number;
  /** In den Kreditraten enthaltene Zinsen (Info) */
  interest: number;
  runningCosts: number;
  /** Erstattete Vorsteuer abzüglich Umsatzsteuer auf den Verkauf */
  vatNet: number;
  /** Steuerersparnis aus Betriebsausgaben abzüglich Steuer auf Veräußerungsgewinn */
  incomeTaxNet: number;
  /** Marktwert des Fahrzeugs am Ende (brutto), 0 bei Rückgabe */
  endAssetValue: number;
  remainingDebt: number;
  /** Summe aller Zahlungen minus Endvermögen, ohne Zinseffekt */
  nominalNetCost: number;
  /** Entgangene bzw. gewonnene Zinsen durch das Zahlungsprofil */
  opportunityCost: number;
  /** Entscheidungsgröße: Kosten zum Laufzeitende inkl. Zinseffekt */
  totalCost: number;
  monthlyEquivalent: number;
  costPerKm: number;
  /** Ø laufende Monatsbelastung (Raten + laufende Kosten, brutto) */
  recurringMonthly: number;
  monthlyRate: number;
  leaseSettlement?: LeaseSettlement;
  /** Kumulierte Kosten je Monat 0 … H (Zahlungen inkl. Zinseffekt minus aktuelles Nettovermögen) */
  timeline: number[];
}

export interface AcquisitionResult {
  horizonMonths: number;
  endDate: string;
  opportunityRate: number;
  marketValueAtEnd: number;
  valueCurveExtrapolated: boolean;
  variants: AcquisitionVariantResult[];
  cheapest: AcquisitionVariantKind | null;
  breakEvenEndValue: Array<{ kind: 'cash' | 'financed'; endValue: number | null }>;
  breakEvenAnnualKm: Array<{ kind: 'cash' | 'financed'; annualKm: number | null }>;
  sensitivity: Array<{
    valueScale: number;
    endValue: number;
    costs: Partial<Record<AcquisitionVariantKind, number>>;
  }>;
  warnings: string[];
}

interface EvalOptions {
  valueScale: number;
  annualKm: number;
}

interface Context {
  comp: AcquisitionComparison;
  horizon: number;
  monthlyRate: Decimal;
  inflation: number;
  roundingMode: RoundingMode;
  loanSchedule: LoanScheduleResult | null;
}

export function defaultOpportunityRate(profile: LiquidityProfile): number {
  return toNumber(
    d(profile.savingsInterestRate)
      .mul(ONE.minus(d(profile.capitalGainsTaxRate)))
      .toDecimalPlaces(6)
  );
}

/** Marktwert (brutto) nach t Monaten; t = 0 ist der Kaufpreis. */
export function assetValueAt(
  comp: AcquisitionComparison,
  month: number,
  valueScale = 1
): { value: number; extrapolated: boolean } {
  if (month <= 0) return { value: comp.purchasePrice, extrapolated: false };
  const model = comp.valueModel;
  const list = d(comp.listPrice);
  let pct: Decimal;
  let extrapolated = false;

  if (model.mode === 'points' && model.points.length > 0) {
    const pts = [{ month: 0, valuePct: 1 }, ...[...model.points].sort((a, b) => a.month - b.month)];
    const last = pts[pts.length - 1] ?? { month: 0, valuePct: 1 };
    if (month >= last.month) {
      pct = d(last.valuePct);
      extrapolated = month > last.month;
    } else {
      let idx = 0;
      while (idx < pts.length - 1 && (pts[idx + 1]?.month ?? 0) < month) idx++;
      const a = pts[idx] ?? last;
      const b = pts[idx + 1] ?? last;
      const span = b.month - a.month;
      const frac = span > 0 ? d(month - a.month).div(span) : ZERO;
      pct = d(a.valuePct).plus(d(b.valuePct).minus(d(a.valuePct)).mul(frac));
    }
  } else {
    const firstYear = d(Math.min(month, 12)).div(TWELVE);
    const later = d(Math.max(0, month - 12)).div(TWELVE);
    pct = ONE.minus(d(model.firstYearLossPct))
      .pow(firstYear)
      .mul(ONE.minus(d(model.annualLossPct)).pow(later));
  }

  return { value: toNumber(roundCent(list.mul(pct).mul(valueScale))), extrapolated };
}

function vatPart(gross: Decimal, rate: number): Decimal {
  return gross.mul(rate).div(1 + rate);
}

function buildLoanSchedule(comp: AcquisitionComparison, roundingMode: RoundingMode) {
  const f = comp.financed;
  const principal = Math.max(0, comp.purchasePrice - f.downPayment);
  if (!f.enabled || principal <= 0) return null;
  const loan = LoanSchema.parse({
    id: 'acquisition-loan',
    name: 'Fahrzeugfinanzierung',
    type: f.balloonPayment > 0 ? 'balloon' : 'annuity',
    principal,
    nominalRate: f.nominalRate,
    termMonths: f.termMonths,
    balloonPayment: f.balloonPayment > 0 ? f.balloonPayment : undefined,
    firstPaymentDate: addMonths(comp.startDate, 1, true),
  });
  return calculateLoanSchedule(loan, {
    roundingMode,
    maxHorizonMonths: Math.max(12, f.termMonths + 1),
  });
}

function evaluateVariant(
  kind: AcquisitionVariantKind,
  ctx: Context,
  opts: EvalOptions
): AcquisitionVariantResult {
  const { comp, horizon: H, monthlyRate: m } = ctx;
  const tax = comp.tax;
  const isBiz = tax.mode === 'business';
  const vatOn = isBiz && tax.vatDeductible;
  const vatRate = tax.vatRate;
  const taxRate = d(isBiz ? tax.incomeTaxRate : 0);

  const gross: Decimal[] = Array.from({ length: H + 1 }, () => ZERO);
  const vatRefund: Decimal[] = Array.from({ length: H + 1 }, () => ZERO);
  const deduction: Decimal[] = Array.from({ length: H + 1 }, () => ZERO);
  const cat = { upfront: ZERO, regular: ZERO, end: ZERO, running: ZERO };

  const pay = (
    t: number,
    amount: Decimal,
    category: keyof typeof cat,
    o: { vat: boolean; deduct: boolean }
  ) => {
    if (t < 0 || t > H || amount.isZero()) return;
    const amt = roundCent(amount, ctx.roundingMode);
    gross[t] = (gross[t] ?? ZERO).plus(amt);
    cat[category] = cat[category].plus(amt);
    const vat = vatOn && o.vat ? roundCent(vatPart(amt, vatRate), ctx.roundingMode) : ZERO;
    vatRefund[t] = (vatRefund[t] ?? ZERO).plus(vat);
    if (isBiz && o.deduct) deduction[t] = (deduction[t] ?? ZERO).plus(amt.minus(vat));
  };

  // Sonstige Kosten je Variante
  for (const item of comp.costs) {
    if (!item.appliesTo.includes(kind)) continue;
    const add = (t: number) => {
      const factor = item.indexed ? d(1 + ctx.inflation).pow(Math.floor(t / 12)) : ONE;
      pay(t, d(item.amount).mul(factor), 'running', { vat: item.vatApplicable, deduct: true });
    };
    if (item.interval === 'monthly') {
      for (let t = 1; t <= H; t++) add(t);
    } else if (item.interval === 'annual') {
      for (let t = 0; t < H; t += 12) add(t);
    } else if (item.month <= H) {
      add(item.month);
    }
  }

  // Abschreibung (Kauf) bzw. Buchwert der übernommenen Kaufoption
  let assetBase = ZERO;
  let afaPerMonth = ZERO;
  let holdsAssetFrom: number | null = null;
  let interest = ZERO;
  let monthlyRate = 0;
  let leaseSettlement: LeaseSettlement | undefined;
  const debtAt: Decimal[] = Array.from({ length: H + 1 }, () => ZERO);

  const purchase = d(comp.purchasePrice);
  const purchaseVat = vatOn ? roundCent(vatPart(purchase, vatRate), ctx.roundingMode) : ZERO;

  if (kind === 'cash' || kind === 'financed') {
    holdsAssetFrom = 0;
    assetBase = purchase.minus(purchaseVat);
    afaPerMonth = assetBase.div(tax.depreciationMonths);
    if (isBiz) {
      for (let t = 1; t <= Math.min(H, tax.depreciationMonths); t++) {
        deduction[t] = (deduction[t] ?? ZERO).plus(afaPerMonth);
      }
    }
  }

  let endValue = d(assetValueAt(comp, H, opts.valueScale).value);

  if (kind === 'cash') {
    pay(0, purchase, 'upfront', { vat: true, deduct: false });
  } else if (kind === 'financed') {
    const f = comp.financed;
    const down = Decimal.min(purchase, d(f.downPayment));
    gross[0] = (gross[0] ?? ZERO).plus(down);
    cat.upfront = cat.upfront.plus(down);
    vatRefund[0] = (vatRefund[0] ?? ZERO).plus(purchaseVat);
    pay(0, d(f.oneTimeFee), 'upfront', { vat: false, deduct: true });

    const sched = ctx.loanSchedule;
    const periods = sched?.periods ?? [];
    const principal = purchase.minus(down);
    debtAt[0] = principal;
    const regularRate = d(periods[0]?.totalPayment ?? 0);
    monthlyRate = toNumber(regularRate);
    let lastBalance = principal;
    for (let k = 0; k < periods.length; k++) {
      const p = periods[k];
      const t = k + 1;
      if (!p || t > H) break;
      const payment = d(p.totalPayment);
      const isBalloonPeriod = f.balloonPayment > 0 && k === periods.length - 1 && k > 0;
      const balloonPart = isBalloonPeriod ? Decimal.max(ZERO, payment.minus(regularRate)) : ZERO;
      gross[t] = (gross[t] ?? ZERO).plus(payment);
      cat.regular = cat.regular.plus(payment.minus(balloonPart));
      cat.end = cat.end.plus(balloonPart);
      interest = interest.plus(d(p.interest));
      if (isBiz) deduction[t] = (deduction[t] ?? ZERO).plus(d(p.interest));
      lastBalance = d(p.closingBalance);
      debtAt[t] = lastBalance;
    }
    // Monate nach Kreditende: keine Restschuld
    for (let t = periods.length + 1; t <= H; t++) debtAt[t] = ZERO;
    if (periods.length >= H) debtAt[H] = lastBalance;

    if (f.guaranteedBuyback && f.balloonPayment > 0 && f.termMonths <= H) {
      endValue = Decimal.max(endValue, d(f.balloonPayment));
    }
  } else {
    const l = comp.lease;
    monthlyRate = l.monthlyRate;
    const spread = isBiz && tax.spreadLeaseDownPayment;
    pay(0, d(l.downPayment), 'upfront', { vat: true, deduct: !spread });
    if (spread && l.downPayment > 0) {
      const downNet = d(l.downPayment).minus(
        vatOn ? roundCent(vatPart(d(l.downPayment), vatRate), ctx.roundingMode) : ZERO
      );
      for (let t = 1; t <= H; t++) {
        deduction[t] = (deduction[t] ?? ZERO).plus(downNet.div(H));
      }
    }
    pay(0, d(l.oneTimeFees), 'upfront', { vat: true, deduct: true });
    for (let t = 1; t <= H; t++) {
      pay(t, d(l.monthlyRate), 'regular', { vat: true, deduct: true });
    }

    const drivenKm = d(opts.annualKm).mul(H).div(TWELVE);
    const contractedKm = d(l.contractedAnnualKm).mul(H).div(TWELVE);
    let kmAmount = ZERO;
    let excessKm = ZERO;
    let shortfallKm = ZERO;
    let residualDifference = ZERO;
    let damages = ZERO;
    let purchaseOption = ZERO;

    if (l.endOption === 'buy') {
      purchaseOption = d(l.purchaseOptionPrice);
      pay(H, purchaseOption, 'end', { vat: true, deduct: false });
      holdsAssetFrom = H;
      assetBase = purchaseOption.minus(
        vatOn ? roundCent(vatPart(purchaseOption, vatRate), ctx.roundingMode) : ZERO
      );
    } else {
      endValue = ZERO;
      if (l.kind === 'mileage') {
        const diff = drivenKm.minus(contractedKm);
        if (diff.gt(l.toleranceKm)) {
          excessKm = diff.minus(l.toleranceKm);
          kmAmount = roundCent(excessKm.mul(l.excessKmRate), ctx.roundingMode);
        } else if (diff.neg().gt(l.toleranceKm)) {
          shortfallKm = diff.neg().minus(l.toleranceKm);
          kmAmount = roundCent(shortfallKm.mul(l.shortfallKmRate), ctx.roundingMode).neg();
        }
      } else {
        const market = d(assetValueAt(comp, H, opts.valueScale).value);
        const gap = d(l.residualValue).minus(market);
        residualDifference = gap.gte(0) ? gap : gap.mul(l.surplusSharePct);
        residualDifference = roundCent(residualDifference, ctx.roundingMode);
      }
      damages = d(l.expectedReturnDamages);
      pay(H, kmAmount.plus(residualDifference).plus(damages), 'end', { vat: true, deduct: true });
    }

    leaseSettlement = {
      drivenKm: toNumber(drivenKm.round()),
      contractedKm: toNumber(contractedKm.round()),
      excessKm: toNumber(excessKm.round()),
      shortfallKm: toNumber(shortfallKm.round()),
      kmAmount: toNumber(kmAmount),
      residualDifference: toNumber(residualDifference),
      damages: toNumber(damages),
      purchaseOption: toNumber(purchaseOption),
      total: toNumber(kmAmount.plus(residualDifference).plus(damages).plus(purchaseOption)),
    };
  }

  const holdsAtEnd = holdsAssetFrom !== null;
  if (!holdsAtEnd) endValue = ZERO;

  const bookValueAt = (t: number): Decimal => {
    if (holdsAssetFrom === null) return ZERO;
    if (holdsAssetFrom > 0) return assetBase; // Kaufoption am Ende: noch keine AfA im Zeitraum
    return Decimal.max(ZERO, assetBase.minus(afaPerMonth.mul(Math.min(t, tax.depreciationMonths))));
  };

  // Nettovermögen aus dem Fahrzeug, wenn es im Monat t verkauft würde
  const assetWealthAt = (t: number, marketValue: Decimal) => {
    const saleVat = vatOn ? roundCent(vatPart(marketValue, vatRate), ctx.roundingMode) : ZERO;
    const saleTax = isBiz
      ? roundCent(taxRate.mul(marketValue.minus(saleVat).minus(bookValueAt(t))), ctx.roundingMode)
      : ZERO;
    return { wealth: marketValue.minus(saleVat).minus(saleTax), saleVat, saleTax };
  };

  const growth = ONE.plus(m.div(TWELVE));
  const timeline: number[] = [];
  let acc = ZERO;
  let nominal = ZERO;
  let totalVatRefund = ZERO;
  let totalDeduction = ZERO;

  for (let t = 0; t <= H; t++) {
    const c = (gross[t] ?? ZERO)
      .minus(vatRefund[t] ?? ZERO)
      .minus(taxRate.mul(deduction[t] ?? ZERO));
    acc = acc.mul(growth).plus(c);
    nominal = nominal.plus(c);
    totalVatRefund = totalVatRefund.plus(vatRefund[t] ?? ZERO);
    totalDeduction = totalDeduction.plus(deduction[t] ?? ZERO);

    let position = ZERO.minus(debtAt[t] ?? ZERO);
    if (t === H) {
      if (holdsAtEnd) position = position.plus(assetWealthAt(t, endValue).wealth);
    } else if (holdsAssetFrom !== null && holdsAssetFrom <= t) {
      const mv = d(assetValueAt(comp, t, t === 0 ? 1 : opts.valueScale).value);
      position = position.plus(assetWealthAt(t, mv).wealth);
    }
    timeline.push(toNumber(roundCent(acc.minus(position))));
  }

  const end = holdsAtEnd
    ? assetWealthAt(H, endValue)
    : { wealth: ZERO, saleVat: ZERO, saleTax: ZERO };
  const remainingDebt = debtAt[H] ?? ZERO;
  const endAdjustment = remainingDebt.minus(end.wealth);
  const totalCost = roundCent(acc.plus(endAdjustment), ctx.roundingMode);
  const nominalNetCost = roundCent(nominal.plus(endAdjustment), ctx.roundingMode);
  const drivenKmTotal = d(opts.annualKm).mul(H).div(TWELVE);

  return {
    kind,
    label: ACQUISITION_VARIANT_LABELS[kind],
    upfront: toNumber(roundCent(cat.upfront)),
    regularPayments: toNumber(roundCent(cat.regular)),
    endPayments: toNumber(roundCent(cat.end)),
    interest: toNumber(roundCent(interest)),
    runningCosts: toNumber(roundCent(cat.running)),
    vatNet: toNumber(roundCent(totalVatRefund.minus(end.saleVat))),
    incomeTaxNet: toNumber(roundCent(taxRate.mul(totalDeduction).minus(end.saleTax))),
    endAssetValue: toNumber(roundCent(endValue)),
    remainingDebt: toNumber(roundCent(remainingDebt)),
    nominalNetCost: toNumber(nominalNetCost),
    opportunityCost: toNumber(totalCost.minus(nominalNetCost)),
    totalCost: toNumber(totalCost),
    monthlyEquivalent: toNumber(roundCent(totalCost.div(H))),
    costPerKm: drivenKmTotal.gt(0) ? toNumber(totalCost.div(drivenKmTotal).toDecimalPlaces(3)) : 0,
    recurringMonthly: toNumber(roundCent(cat.regular.plus(cat.running).div(H))),
    monthlyRate,
    leaseSettlement,
    timeline,
  };
}

function enabledKinds(comp: AcquisitionComparison): AcquisitionVariantKind[] {
  const kinds: AcquisitionVariantKind[] = [];
  if (comp.cash.enabled) kinds.push('cash');
  if (comp.financed.enabled) kinds.push('financed');
  if (comp.lease.enabled) kinds.push('lease');
  return kinds;
}

function bisect(fn: (x: number) => number, lo: number, hi: number): number | null {
  let fLo = fn(lo);
  const fHi = fn(hi);
  if (fLo === 0) return lo;
  if (fHi === 0) return hi;
  if (Math.sign(fLo) === Math.sign(fHi)) return null;
  let a = lo;
  let b = hi;
  for (let i = 0; i < 60; i++) {
    const mid = (a + b) / 2;
    const fMid = fn(mid);
    if (Math.abs(fMid) < 0.005) return mid;
    if (Math.sign(fMid) === Math.sign(fLo)) {
      a = mid;
      fLo = fMid;
    } else {
      b = mid;
    }
  }
  return (a + b) / 2;
}

export function compareAcquisition(
  comp: AcquisitionComparison,
  profile: LiquidityProfile,
  roundingMode: RoundingMode = 'half_up'
): AcquisitionResult {
  const horizon = comp.horizonMonths;
  const opportunityRate = comp.opportunityRate ?? defaultOpportunityRate(profile);
  const ctx: Context = {
    comp,
    horizon,
    monthlyRate: d(opportunityRate),
    inflation: profile.inflationRate,
    roundingMode,
    loanSchedule: buildLoanSchedule(comp, roundingMode),
  };
  const base: EvalOptions = { valueScale: 1, annualKm: comp.annualKm };
  const kinds = enabledKinds(comp);
  const variants = kinds.map((k) => evaluateVariant(k, ctx, base));

  const cheapest =
    variants.length > 0
      ? variants.reduce((best, v) => (v.totalCost < best.totalCost ? v : best)).kind
      : null;

  const endInfo = assetValueAt(comp, horizon);
  const total = (kind: AcquisitionVariantKind, o: EvalOptions) =>
    evaluateVariant(kind, ctx, o).totalCost;

  const buyKinds = kinds.filter((k): k is 'cash' | 'financed' => k !== 'lease');
  const leaseOn = kinds.includes('lease');

  const breakEvenEndValue = leaseOn
    ? buyKinds.map((kind) => {
        const s = bisect(
          (scale) =>
            total(kind, { ...base, valueScale: scale }) -
            total('lease', { ...base, valueScale: scale }),
          0,
          3
        );
        return { kind, endValue: s === null ? null : Math.round(endInfo.value * s) };
      })
    : [];

  const kmRelevant = leaseOn && comp.lease.kind === 'mileage' && comp.lease.endOption === 'return';
  const breakEvenAnnualKm = kmRelevant
    ? buyKinds.map((kind) => {
        const buyCost = total(kind, base);
        const km = bisect((annualKm) => buyCost - total('lease', { ...base, annualKm }), 0, 200000);
        return { kind, annualKm: km === null ? null : Math.round(km / 100) * 100 };
      })
    : [];

  const sensitivity = [0.8, 0.9, 1, 1.1, 1.2].map((valueScale) => {
    const costs: Partial<Record<AcquisitionVariantKind, number>> = {};
    for (const k of kinds) costs[k] = total(k, { ...base, valueScale });
    return { valueScale, endValue: Math.round(endInfo.value * valueScale), costs };
  });

  const warnings: string[] = [];
  if (endInfo.extrapolated) {
    warnings.push(
      'Die Wertkurve endet vor dem Laufzeitende; für die Monate danach gilt der letzte Stützpunkt.'
    );
  }
  if (comp.financed.enabled && comp.financed.termMonths > horizon) {
    const fin = variants.find((v) => v.kind === 'financed');
    if (fin && fin.remainingDebt > 0) {
      warnings.push(
        'Die Finanzierung läuft länger als der Betrachtungszeitraum; die Restschuld wird am Ende abgezogen.'
      );
    }
  }
  if (comp.financed.enabled && comp.financed.balloonPayment > comp.purchasePrice) {
    warnings.push('Die Schlussrate ist höher als der Kaufpreis.');
  }
  if (comp.lease.enabled && comp.lease.monthlyRate <= 0) {
    warnings.push('Für das Leasing ist noch keine Monatsrate eingetragen.');
  }

  return {
    horizonMonths: horizon,
    endDate: addMonths(comp.startDate, horizon, true),
    opportunityRate,
    marketValueAtEnd: endInfo.value,
    valueCurveExtrapolated: endInfo.extrapolated,
    variants,
    cheapest,
    breakEvenEndValue,
    breakEvenAnnualKm,
    sensitivity,
    warnings,
  };
}

/**
 * Startwerte, wenn ein Projekt noch keinen Vergleich hat. Hat das Projekt genau einen
 * Kredit, übernimmt die Variante „Finanzierter Kauf“ dessen Betrag, Zins, Laufzeit und
 * Schlussrate; Startdatum ist ein Monat vor der ersten Rate, der Zeitraum die Laufzeit.
 */
export function createDefaultAcquisition(project: {
  purchasePrice?: number;
  loans?: Loan[];
}): AcquisitionComparison {
  const price = project.purchasePrice ?? 42000;
  const loan = project.loans?.length === 1 ? project.loans[0] : undefined;
  const term =
    loan?.termMonths !== undefined && loan.termMonths >= 6 && loan.termMonths <= 120
      ? loan.termMonths
      : 48;
  const firstPayment = loan?.firstPaymentDate ?? loan?.repaymentStartDate;
  return {
    assetName: 'Fahrzeug',
    startDate: firstPayment ? addMonths(firstPayment, -1, true) : '2027-01-31',
    horizonMonths: term,
    listPrice: Math.round(price / 0.92),
    purchasePrice: price,
    annualKm: 15000,
    valueModel: { mode: 'simple', firstYearLossPct: 0.24, annualLossPct: 0.12, points: [] },
    tax: {
      mode: 'private',
      vatDeductible: true,
      vatRate: 0.19,
      incomeTaxRate: 0.42,
      depreciationMonths: 72,
      spreadLeaseDownPayment: true,
    },
    cash: { enabled: true },
    financed: {
      enabled: true,
      downPayment: loan ? Math.max(0, price - loan.principal) : Math.round(price * 0.2),
      nominalRate: loan?.nominalRate ?? 0.0499,
      termMonths: term,
      balloonPayment: loan?.balloonPayment ?? 0,
      oneTimeFee: 0,
      guaranteedBuyback: false,
    },
    lease: {
      enabled: true,
      kind: 'mileage',
      monthlyRate: Math.round(price * 0.011),
      downPayment: 3000,
      oneTimeFees: 990,
      contractedAnnualKm: 15000,
      excessKmRate: 0.08,
      shortfallKmRate: 0.04,
      toleranceKm: 2500,
      residualValue: 0,
      surplusSharePct: 0.75,
      expectedReturnDamages: 500,
      endOption: 'return',
      purchaseOptionPrice: 0,
    },
    costs: [
      {
        id: 'cost-insurance-full',
        label: 'Vollkasko (Pflicht bei Leasing/Finanzierung)',
        amount: 95,
        interval: 'monthly',
        month: 0,
        indexed: true,
        vatApplicable: false,
        appliesTo: ['financed', 'lease'],
      },
      {
        id: 'cost-insurance-partial',
        label: 'Teilkasko (Barkauf)',
        amount: 60,
        interval: 'monthly',
        month: 0,
        indexed: true,
        vatApplicable: false,
        appliesTo: ['cash'],
      },
      {
        id: 'cost-tax',
        label: 'Kfz-Steuer',
        amount: 180,
        interval: 'annual',
        month: 0,
        indexed: false,
        vatApplicable: false,
        appliesTo: ['cash', 'financed', 'lease'],
      },
      {
        id: 'cost-service',
        label: 'Wartung & Inspektion',
        amount: 450,
        interval: 'annual',
        month: 0,
        indexed: true,
        vatApplicable: true,
        appliesTo: ['cash', 'financed', 'lease'],
      },
      {
        id: 'cost-energy',
        label: 'Kraftstoff / Strom',
        amount: 160,
        interval: 'monthly',
        month: 0,
        indexed: true,
        vatApplicable: true,
        appliesTo: ['cash', 'financed', 'lease'],
      },
    ],
  };
}
