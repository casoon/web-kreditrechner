import { z } from 'zod';
import { addMonths, annuityPaymentForTerm, d, monthsBetween, toNumber } from './math.ts';
import {
  type DataQuality,
  IsoDateSchema,
  type KfwTemplateRef,
  type Loan,
  PaymentIntervalSchema,
} from './types.ts';

/**
 * KfW-Programmvorlagen: statische, gebündelte Daten mit Quellen und Stand.
 * Vorlagen füllen Felder vor; sie sind keine Regeln und werden nie als bestätigt markiert.
 */

export const KfwSourceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  publisher: z.string().min(1),
  url: z.url(),
  /** Stand des Dokuments bzw. Datum des Archiv-Schnappschusses */
  stand: IsoDateSchema,
  kind: z.enum(['official', 'archived_official']),
});
export type KfwSource = z.infer<typeof KfwSourceSchema>;

export const KfwVariantSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  minTermYears: z.number().int().positive(),
  maxTermYears: z.number().int().positive(),
  minGraceYears: z.number().int().nonnegative().default(0),
  maxGraceYears: z.number().int().nonnegative(),
  /** Jahre Zinsbindung; `null` = Zinsbindung über die gesamte Laufzeit */
  fixedRateYears: z.number().int().positive().nullable(),
  defaultTermYears: z.number().int().positive(),
  defaultGraceYears: z.number().int().nonnegative(),
});
export type KfwVariant = z.infer<typeof KfwVariantSchema>;

export const KfwProgrammeSchema = z.object({
  id: z.string().min(1),
  number: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(['active', 'discontinued']),
  availableFrom: IsoDateSchema.optional(),
  availableUntil: IsoDateSchema.optional(),
  purpose: z.string().min(1),
  maxAmount: z.number().positive().optional(),
  maxAmountNote: z.string().min(1),
  paymentInterval: PaymentIntervalSchema.optional(),
  graceNote: z.string().optional(),
  specialRepayment: z.object({
    /** Kostenfreie außerplanmäßige Tilgung während der Zinsbindung */
    freeDuringFixedRate: z.boolean().nullable(),
    note: z.string().min(1),
  }),
  variants: z.array(KfwVariantSchema).min(1),
  sourceRefs: z.array(z.string().min(1)).min(1),
});
export type KfwProgramme = z.infer<typeof KfwProgrammeSchema>;

export const KfwRateSchema = z.object({
  programmeId: z.string().min(1),
  variantId: z.string().min(1),
  /** Erster Tag, für den der Satz belegt ist */
  validFrom: IsoDateSchema,
  /** Letzter Tag, für den der Satz belegt ist (inklusive) */
  validTo: IsoDateSchema,
  nominalRate: z.number().min(0).max(0.2),
  effectiveRate: z.number().min(0).max(0.2).optional(),
  sourceRef: z.string().min(1),
});
export type KfwRate = z.infer<typeof KfwRateSchema>;

export const KfwCatalogSchema = z
  .object({
    stand: IsoDateSchema,
    notice: z.string().min(1),
    sources: z.array(KfwSourceSchema).min(1),
    programmes: z.array(KfwProgrammeSchema).min(1),
    rates: z.array(KfwRateSchema),
  })
  .superRefine((catalog, ctx) => {
    const sourceIds = new Set(catalog.sources.map((s) => s.id));
    const variants = new Set(
      catalog.programmes.flatMap((p) => p.variants.map((v) => `${p.id}/${v.id}`))
    );
    for (const p of catalog.programmes) {
      for (const ref of p.sourceRefs) {
        if (!sourceIds.has(ref)) {
          ctx.addIssue({ code: 'custom', message: `Unbekannte Quelle ${ref} in Programm ${p.id}` });
        }
      }
      for (const v of p.variants) {
        if (
          v.minTermYears > v.maxTermYears ||
          v.defaultTermYears < v.minTermYears ||
          v.defaultTermYears > v.maxTermYears ||
          v.defaultGraceYears < v.minGraceYears ||
          v.defaultGraceYears > v.maxGraceYears
        ) {
          ctx.addIssue({ code: 'custom', message: `Ungültige Spannen in Variante ${v.id}` });
        }
      }
    }
    for (const r of catalog.rates) {
      if (!sourceIds.has(r.sourceRef)) {
        ctx.addIssue({ code: 'custom', message: `Unbekannte Quelle ${r.sourceRef} bei Zinssatz` });
      }
      if (!variants.has(`${r.programmeId}/${r.variantId}`)) {
        ctx.addIssue({
          code: 'custom',
          message: `Unbekannte Variante ${r.programmeId}/${r.variantId} bei Zinssatz`,
        });
      }
      if (r.validTo < r.validFrom) {
        ctx.addIssue({ code: 'custom', message: `validTo vor validFrom bei ${r.variantId}` });
      }
    }
  });
export type KfwCatalog = z.infer<typeof KfwCatalogSchema>;

let catalogPromise: Promise<KfwCatalog> | undefined;

/** Lädt die gebündelten Programmdaten (eigener Chunk, erst bei Bedarf). */
export function loadKfwCatalog(): Promise<KfwCatalog> {
  catalogPromise ??= import('./kfw-programmes.json').then((m) => KfwCatalogSchema.parse(m.default));
  return catalogPromise;
}

export function getKfwProgramme(
  catalog: KfwCatalog,
  programmeId: string
): KfwProgramme | undefined {
  return catalog.programmes.find((p) => p.id === programmeId);
}

export function getKfwSource(catalog: KfwCatalog, sourceId: string) {
  return catalog.sources.find((s) => s.id === sourceId);
}

/** Ob das Programm am Datum beantragt werden konnte (soweit Start/Ende bekannt). */
export function isProgrammeAvailableAt(programme: KfwProgramme, date: string): boolean {
  if (programme.availableFrom && date < programme.availableFrom) return false;
  if (programme.availableUntil && date > programme.availableUntil) return false;
  return true;
}

/** Belegter Sollzins für Programm/Variante am Datum, sonst `null` (keine Interpolation). */
export function findKfwRate(
  catalog: KfwCatalog,
  programmeId: string,
  variantId: string,
  date: string
): KfwRate | null {
  return (
    catalog.rates.find(
      (r) =>
        r.programmeId === programmeId &&
        r.variantId === variantId &&
        r.validFrom <= date &&
        date <= r.validTo
    ) ?? null
  );
}

/** Nächstliegender belegter Satz vor bzw. nach dem Datum, nur zur Information. */
export function nearestKfwRates(
  catalog: KfwCatalog,
  programmeId: string,
  variantId: string,
  date: string
): { before: KfwRate | null; after: KfwRate | null } {
  const rows = catalog.rates
    .filter((r) => r.programmeId === programmeId && r.variantId === variantId)
    .sort((a, b) => (a.validFrom < b.validFrom ? -1 : 1));
  const before = rows.filter((r) => r.validTo < date).at(-1) ?? null;
  const after = rows.find((r) => r.validFrom > date) ?? null;
  return { before, after };
}

export interface ResolvedKfwRate {
  rate: KfwRate;
  /** `sourced` = am Datum belegt; `current` = Datum nach dem Stand, letzter Satz als Annahme */
  basis: 'sourced' | 'current';
}

/**
 * Sollzins für ein Datum: belegt, oder bei Daten nach dem Stand der aktuelle Satz als Annahme.
 * Für Zeiträume ohne Beleg `null`.
 */
export function resolveKfwRate(
  catalog: KfwCatalog,
  programmeId: string,
  variantId: string,
  date: string
): ResolvedKfwRate | null {
  const sourced = findKfwRate(catalog, programmeId, variantId, date);
  if (sourced) return { rate: sourced, basis: 'sourced' };
  if (date <= catalog.stand) return null;
  const current = catalog.rates.find(
    (r) => r.programmeId === programmeId && r.variantId === variantId && r.validTo === catalog.stand
  );
  return current ? { rate: current, basis: 'current' } : null;
}

export interface KfwTemplateSelection {
  programmeId: string;
  variantId: string;
  /** Datum der Zusage bzw. des Vertrags */
  contractDate: string;
  termYears: number;
  graceYears: number;
}

export interface KfwTemplateResult {
  loan: Loan;
  /** Feldname → Herkunft der übernommenen Werte */
  applied: Record<string, DataQuality>;
  /** Felder, die bestätigt sind und deshalb nicht überschrieben wurden */
  keptConfirmed: string[];
  rate: ResolvedKfwRate | null;
  warnings: string[];
}

/** Letzter Tag des Monats, der `months` Monate nach dem Monat von `iso` liegt. */
function monthEnd(iso: string, months = 0): string {
  const firstOfNext = addMonths(`${iso.slice(0, 7)}-01`, months + 1);
  const date = new Date(`${firstOfNext}T00:00:00Z`);
  date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

function templateWarnings(
  programme: KfwProgramme,
  rate: ResolvedKfwRate | null,
  principal: number,
  contractDate: string
): string[] {
  const warnings: string[] = [];
  if (!rate) {
    warnings.push(
      'Für dieses Datum liegt kein belegter Sollzins vor. Der bisherige Sollzins bleibt stehen.'
    );
  } else if (rate.basis === 'current') {
    warnings.push(
      'Das Datum liegt nach dem Stand der Programmdaten. Übernommen ist der zuletzt veröffentlichte Sollzins als Annahme.'
    );
  }
  if (programme.maxAmount !== undefined && principal > programme.maxAmount) {
    warnings.push(
      `Der Darlehensbetrag liegt über dem Höchstbetrag des Programms (${programme.maxAmountNote}).`
    );
  }
  if (!isProgrammeAvailableAt(programme, contractDate)) {
    warnings.push('Das Programm war zum gewählten Vertragsdatum nicht im Angebot der KfW.');
  }
  return warnings;
}

/**
 * Übernimmt eine Programmvorlage in ein Darlehen.
 * - Bestätigte Felder (`provenance[field] === 'confirmed'`) bleiben unverändert.
 * - Sollzins aus der Zinstabelle → `derived`; Laufzeit, Anlaufjahre, Termine → `planned`.
 * - Ohne belegten Zinssatz bleibt der bisherige Sollzins stehen.
 */
export function applyKfwTemplate(
  catalog: KfwCatalog,
  loan: Loan,
  selection: KfwTemplateSelection
): KfwTemplateResult {
  const programme = getKfwProgramme(catalog, selection.programmeId);
  const variant = programme?.variants.find((v) => v.id === selection.variantId);
  if (!programme || !variant) {
    throw new Error(`Unbekannte KfW-Vorlage ${selection.programmeId}/${selection.variantId}`);
  }

  const termYears = Math.min(
    variant.maxTermYears,
    Math.max(variant.minTermYears, Math.round(selection.termYears))
  );
  const graceYears = Math.min(
    variant.maxGraceYears,
    Math.max(variant.minGraceYears, Math.round(selection.graceYears)),
    termYears - 1
  );
  const termMonths = termYears * 12;
  const graceMonths = graceYears * 12;
  const rate = resolveKfwRate(catalog, programme.id, variant.id, selection.contractDate);

  const next: Loan = { ...loan, type: 'kfw' };
  const provenance = { ...loan.provenance };
  const applied: Record<string, DataQuality> = {};
  const keptConfirmed: string[] = [];

  const set = <K extends keyof Loan>(field: K, value: Loan[K], quality: DataQuality) => {
    if (provenance[field] === 'confirmed') {
      if (next[field] !== value) keptConfirmed.push(field);
      return;
    }
    next[field] = value;
    provenance[field] = quality;
    applied[field] = quality;
  };

  if (!next.lender.trim()) next.lender = 'KfW';
  if (/^Neues Darlehen/.test(next.name)) {
    next.name = `KfW ${programme.number} ${programme.name}`;
  }

  set('contractDate', selection.contractDate, 'planned');
  set('termMonths', termMonths, 'planned');
  set('payInterestDuringGrace', true, 'planned');
  if (programme.paymentInterval) set('paymentInterval', programme.paymentInterval, 'planned');

  // Erste Zahlung (Zinsen) am Monatsende nach der Zusage; Tilgung nach den Anlaufjahren.
  const plannedFirstPayment = monthEnd(selection.contractDate, 1);
  const plannedRepaymentStart = monthEnd(selection.contractDate, 1 + graceMonths);
  set('firstPaymentDate', plannedFirstPayment, 'planned');
  set('repaymentStartDate', plannedRepaymentStart, 'planned');
  // Ist die erste Zahlung bestätigt, zählt die tilgungsfreie Zeit ab dort.
  const firstPayment = next.firstPaymentDate ?? plannedFirstPayment;
  set(
    'gracePeriodMonths',
    Math.max(0, monthsBetween(firstPayment, plannedRepaymentStart)),
    'planned'
  );

  const fixedRateMonths =
    variant.fixedRateYears === null ? termMonths : variant.fixedRateYears * 12;
  set('fixedRateEndDate', monthEnd(selection.contractDate, fixedRateMonths - 1), 'derived');

  if (rate) {
    // Belegter Satz: abgeleitet; Satz vom Stand für ein späteres Datum: nur geplant
    const quality: DataQuality = rate.basis === 'sourced' ? 'derived' : 'planned';
    set('nominalRate', rate.rate.nominalRate, quality);
    if (rate.rate.effectiveRate !== undefined) {
      set('effectiveAnnualRate', rate.rate.effectiveRate, quality);
    }
  }

  const nominalRate = next.nominalRate ?? 0;
  const amortizationMonths = termMonths - graceMonths;
  if (amortizationMonths > 0 && next.principal > 0) {
    const payment = toNumber(
      annuityPaymentForTerm(d(next.principal), d(nominalRate), amortizationMonths)
    );
    set('monthlyPayment', payment, 'derived');
  }
  // Die Rate wird direkt gesetzt; die Anfangstilgung ergibt sich daraus.
  if (applied.monthlyPayment && provenance.initialRepaymentRate !== 'confirmed') {
    next.initialRepaymentRate = undefined;
    delete provenance.initialRepaymentRate;
  }

  const freeSpecial = programme.specialRepayment.freeDuringFixedRate;
  if (freeSpecial !== null) {
    set('specialRepaymentRight', { enabled: freeSpecial }, 'planned');
  }

  const warnings = templateWarnings(programme, rate, next.principal, selection.contractDate);

  const kfwTemplate: KfwTemplateRef = {
    programmeId: programme.id,
    variantId: variant.id,
    contractDate: selection.contractDate,
    catalogStand: catalog.stand,
    rateValidFrom: rate?.rate.validFrom,
    rateSourceRef: rate?.rate.sourceRef,
  };
  next.kfwTemplate = kfwTemplate;
  next.provenance = provenance;

  return { loan: next, applied, keptConfirmed, rate, warnings };
}
