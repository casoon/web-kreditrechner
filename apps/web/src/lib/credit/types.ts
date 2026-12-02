import { z } from 'zod';

export const SCHEMA_VERSION = 1 as const;

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum muss im Format JJJJ-MM-TT vorliegen');

export const LoanTypeSchema = z.enum([
  'annuity',
  'constant_repayment',
  'bullet',
  'kfw',
  'private',
  'installment',
  'variable',
  'balloon',
  'custom',
]);
export type LoanType = z.infer<typeof LoanTypeSchema>;

export const LOAN_TYPE_LABELS: Record<LoanType, string> = {
  annuity: 'Annuitätendarlehen',
  constant_repayment: 'Tilgungsdarlehen (konstante Tilgung)',
  bullet: 'Endfälliges Darlehen',
  kfw: 'KfW-Darlehen',
  private: 'Privatdarlehen',
  installment: 'Ratenkredit',
  variable: 'Variables Darlehen',
  balloon: 'Ballonfinanzierung (Schlussrate)',
  custom: 'Individuelles Darlehen',
};

export const LoanStatusSchema = z.enum(['active', 'planned', 'paid_off', 'consolidated']);
export type LoanStatus = z.infer<typeof LoanStatusSchema>;

export const PaymentIntervalSchema = z.enum(['monthly', 'quarterly', 'semiannual', 'annual']);
export type PaymentInterval = z.infer<typeof PaymentIntervalSchema>;

export const DataQualitySchema = z.enum([
  'confirmed',
  'derived',
  'planned',
  'simulated',
  'paid_off',
]);
export type DataQuality = z.infer<typeof DataQualitySchema>;

export const DATA_QUALITY_LABELS: Record<DataQuality, string> = {
  confirmed: 'Bestätigt',
  derived: 'Abgeleitet',
  planned: 'Geplant',
  simulated: 'Simuliert',
  paid_off: 'Getilgt',
};

export const InterestConventionSchema = z.enum(['monthly_12', 'act_360', 'thirty_360']);
export type InterestConvention = z.infer<typeof InterestConventionSchema>;

export const RoundingModeSchema = z.enum(['half_up', 'half_even']);
export type RoundingMode = z.infer<typeof RoundingModeSchema>;

export const EventTypeSchema = z.enum([
  'contract_signed',
  'disbursement',
  'repayment_start',
  'grace_period_end',
  'special_repayment',
  'rate_change',
  'interest_change',
  'fixed_rate_end',
  'prolongation',
  'refinancing',
  'partial_redemption',
  'loan_consolidation',
  'full_repayment',
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  contract_signed: 'Kreditabschluss',
  disbursement: 'Auszahlung',
  repayment_start: 'Tilgungsbeginn',
  grace_period_end: 'Ende tilgungsfreie Phase',
  special_repayment: 'Sondertilgung',
  rate_change: 'Ratenänderung',
  interest_change: 'Zinsänderung',
  fixed_rate_end: 'Zinsbindungsende',
  prolongation: 'Prolongation',
  refinancing: 'Umschuldung',
  partial_redemption: 'Teilablösung',
  loan_consolidation: 'Zusammenführung',
  full_repayment: 'Vollständige Rückzahlung',
};

export const EventStatusSchema = z.enum(['confirmed', 'planned', 'simulated']);
export type EventStatus = z.infer<typeof EventStatusSchema>;

export const FinancingEventSchema = z.object({
  id: z.string().min(1),
  type: EventTypeSchema,
  date: IsoDateSchema,
  status: EventStatusSchema.default('planned'),
  label: z.string().optional(),
  amount: z.number().nonnegative().optional(),
  newNominalRate: z.number().min(0).max(1).optional(),
  newMonthlyPayment: z.number().nonnegative().optional(),
  newRepaymentRate: z.number().min(0).max(1).optional(),
  newFixedRateEndDate: IsoDateSchema.optional(),
  fees: z.number().nonnegative().optional(),
  targetLoanId: z.string().optional(),
  sourceLoanIds: z.array(z.string()).optional(),
  note: z.string().optional(),
});
export type FinancingEvent = z.infer<typeof FinancingEventSchema>;

export const BankBalanceSnapshotSchema = z.object({
  date: IsoDateSchema,
  balance: z.number().nonnegative(),
  confirmedInterestPaid: z.number().nonnegative().optional(),
  sourceNote: z.string().optional(),
});
export type BankBalanceSnapshot = z.infer<typeof BankBalanceSnapshotSchema>;

export const SpecialRepaymentRightSchema = z.object({
  enabled: z.boolean().default(false),
  maxAnnualAmount: z.number().nonnegative().optional(),
  maxAnnualPercent: z.number().min(0).max(1).optional(),
});
export type SpecialRepaymentRight = z.infer<typeof SpecialRepaymentRightSchema>;

export const FieldProvenanceSchema = z.record(z.string(), DataQualitySchema);
export type FieldProvenance = z.infer<typeof FieldProvenanceSchema>;

/** Herkunft einer übernommenen KfW-Programmvorlage (siehe `kfw.ts`) */
export const KfwTemplateRefSchema = z.object({
  programmeId: z.string().min(1),
  variantId: z.string().min(1),
  contractDate: IsoDateSchema,
  /** Stand der gebündelten Programmdaten bei Übernahme */
  catalogStand: IsoDateSchema,
  /** Beginn des belegten Zinssatzes, falls einer übernommen wurde */
  rateValidFrom: IsoDateSchema.optional(),
  rateSourceRef: z.string().optional(),
});
export type KfwTemplateRef = z.infer<typeof KfwTemplateRefSchema>;

export const LoanSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  lender: z.string().default(''),
  type: LoanTypeSchema.default('annuity'),
  status: LoanStatusSchema.default('active'),
  historicalScheduleMode: z.enum(['full', 'summary_only']).default('full'),
  principal: z.number().nonnegative(),
  contractDate: IsoDateSchema.optional(),
  disbursementDate: IsoDateSchema.optional(),
  repaymentStartDate: IsoDateSchema.optional(),
  firstPaymentDate: IsoDateSchema.optional(),
  nominalRate: z.number().min(0).max(1).optional(),
  effectiveAnnualRate: z.number().min(0).max(1).optional(),
  initialRepaymentRate: z.number().min(0).max(1).optional(),
  monthlyPayment: z.number().nonnegative().optional(),
  termMonths: z.number().int().positive().optional(),
  balloonPayment: z.number().nonnegative().optional(),
  fixedRateEndDate: IsoDateSchema.optional(),
  paymentInterval: PaymentIntervalSchema.default('monthly'),
  gracePeriodMonths: z.number().int().nonnegative().default(0),
  payInterestDuringGrace: z.boolean().default(true),
  commitmentInterestRate: z.number().min(0).max(1).optional(),
  oneTimeFee: z.number().nonnegative().default(0),
  recurringFee: z.number().nonnegative().default(0),
  specialRepaymentRight: SpecialRepaymentRightSchema.default({ enabled: false }),
  allowRepaymentRateChange: z.boolean().default(false),
  earlyRepaymentPenalty: z.number().nonnegative().optional(),
  allowNegativeAmortization: z.boolean().default(false),
  bankSnapshot: BankBalanceSnapshotSchema.optional(),
  events: z.array(FinancingEventSchema).default([]),
  provenance: FieldProvenanceSchema.default({}),
  kfwTemplate: KfwTemplateRefSchema.optional(),
  note: z.string().optional(),
});
export type Loan = z.infer<typeof LoanSchema>;

export const LiquidityOneTimeIncomeSchema = z.object({
  id: z.string().min(1),
  date: IsoDateSchema,
  amount: z.number().nonnegative(),
  label: z.string().default('Einmaleinnahme'),
});
export type LiquidityOneTimeIncome = z.infer<typeof LiquidityOneTimeIncomeSchema>;

export const LiquidityProfileSchema = z.object({
  availableLiquidity: z.number().nonnegative().default(0),
  monthlySavings: z.number().nonnegative().default(0),
  oneTimeIncomes: z.array(LiquidityOneTimeIncomeSchema).default([]),
  savingsInterestRate: z.number().min(0).max(1).default(0.025),
  investmentReturnRate: z.number().min(0).max(1).default(0.055),
  capitalGainsTaxRate: z.number().min(0).max(1).default(0.26375),
  taxAllowanceAnnual: z.number().nonnegative().default(1000),
  minimumReserve: z.number().nonnegative().default(10000),
  inflationRate: z.number().min(0).max(0.5).default(0.02),
  loanInterestTaxDeductible: z.boolean().default(false),
  marginalIncomeTaxRate: z.number().min(0).max(1).default(0.35),
});
export type LiquidityProfile = z.infer<typeof LiquidityProfileSchema>;

export const ScenarioLoanOverrideSchema = z.object({
  loanId: z.string().min(1),
  monthlyPayment: z.number().nonnegative().optional(),
  nominalRate: z.number().min(0).max(1).optional(),
  extraEvents: z.array(FinancingEventSchema).default([]),
  replaceSimulatedEvents: z.boolean().default(false),
});
export type ScenarioLoanOverride = z.infer<typeof ScenarioLoanOverrideSchema>;

export const ScenarioSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  color: z.string().default('#496e91'),
  isBaseline: z.boolean().default(false),
  loanOverrides: z.array(ScenarioLoanOverrideSchema).default([]),
  liquidityOverride: LiquidityProfileSchema.partial().optional(),
  createdAt: z.string(),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

// ---------------------------------------------------------------------------
// Vergleichsrechner Kauf / Finanzierung / Leasing (kein Vertrag im Projekt)
// ---------------------------------------------------------------------------

export const AcquisitionVariantKindSchema = z.enum(['cash', 'financed', 'lease']);
export type AcquisitionVariantKind = z.infer<typeof AcquisitionVariantKindSchema>;

export const ACQUISITION_VARIANT_LABELS: Record<AcquisitionVariantKind, string> = {
  cash: 'Barkauf',
  financed: 'Finanzierung',
  lease: 'Leasing',
};

export const AcquisitionCostItemSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Betrag so, wie er bezahlt wird (brutto) */
  amount: z.number().nonnegative(),
  interval: z.enum(['once', 'monthly', 'annual']).default('monthly'),
  /** Nur für `once`: Monat ab Beginn (0 = bei Übernahme) */
  month: z.number().int().nonnegative().default(0),
  /** Mit der Inflationsrate des Projekts jährlich fortschreiben */
  indexed: z.boolean().default(true),
  /** Enthält Umsatzsteuer (bei Vorsteuerabzug relevant); Versicherung, Kfz-Steuer: nein */
  vatApplicable: z.boolean().default(true),
  appliesTo: z.array(AcquisitionVariantKindSchema).default(['cash', 'financed', 'lease']),
});
export type AcquisitionCostItem = z.infer<typeof AcquisitionCostItemSchema>;

export const AssetValuePointSchema = z.object({
  month: z.number().int().positive(),
  /** Marktwert in Prozent vom Listenpreis (0,55 = 55 %) */
  valuePct: z.number().min(0).max(2),
});
export type AssetValuePoint = z.infer<typeof AssetValuePointSchema>;

export const AssetValueModelSchema = z.object({
  mode: z.enum(['simple', 'points']).default('simple'),
  /** Wertverlust im ersten Jahr, bezogen auf den Listenpreis */
  firstYearLossPct: z.number().min(0).max(1).default(0.24),
  /** Wertverlust je Folgejahr, bezogen auf den Vorjahreswert */
  annualLossPct: z.number().min(0).max(1).default(0.12),
  points: z.array(AssetValuePointSchema).default([]),
});
export type AssetValueModel = z.infer<typeof AssetValueModelSchema>;

export const AcquisitionTaxSchema = z.object({
  mode: z.enum(['private', 'business']).default('private'),
  vatDeductible: z.boolean().default(true),
  vatRate: z.number().min(0).max(0.5).default(0.19),
  /** Grenzsteuersatz auf den Gewinn (ESt + Soli + ggf. KiSt bzw. KSt + GewSt) */
  incomeTaxRate: z.number().min(0).max(0.7).default(0.42),
  /** AfA-Nutzungsdauer in Monaten (Pkw laut AfA-Tabelle: 72) */
  depreciationMonths: z.number().int().positive().max(240).default(72),
  /** Leasingsonderzahlung über die Laufzeit verteilen (Rechnungsabgrenzung) statt sofort absetzen */
  spreadLeaseDownPayment: z.boolean().default(true),
});
export type AcquisitionTax = z.infer<typeof AcquisitionTaxSchema>;

export const AcquisitionFinancedSchema = z.object({
  enabled: z.boolean().default(true),
  downPayment: z.number().nonnegative().default(0),
  nominalRate: z.number().min(0).max(1).default(0.0499),
  termMonths: z.number().int().positive().max(120).default(48),
  /** 0 = klassische Ratenfinanzierung, > 0 = Ballon-/Schlussratenfinanzierung */
  balloonPayment: z.number().nonnegative().default(0),
  oneTimeFee: z.number().nonnegative().default(0),
  /** Händler nimmt das Fahrzeug zum Wert der Schlussrate zurück (3-Wege-Finanzierung) */
  guaranteedBuyback: z.boolean().default(false),
});
export type AcquisitionFinanced = z.infer<typeof AcquisitionFinancedSchema>;

export const AcquisitionLeaseSchema = z.object({
  enabled: z.boolean().default(true),
  kind: z.enum(['mileage', 'residual_value']).default('mileage'),
  monthlyRate: z.number().nonnegative().default(0),
  /** Leasingsonderzahlung */
  downPayment: z.number().nonnegative().default(0),
  /** Überführung, Zulassung, Bearbeitung */
  oneTimeFees: z.number().nonnegative().default(0),
  contractedAnnualKm: z.number().nonnegative().default(15000),
  excessKmRate: z.number().nonnegative().default(0.08),
  shortfallKmRate: z.number().nonnegative().default(0.04),
  /** Freigrenze für Mehr- und Minderkilometer */
  toleranceKm: z.number().nonnegative().default(2500),
  /** Restwertleasing: kalkulierter Restwert */
  residualValue: z.number().nonnegative().default(0),
  /** Restwertleasing: Anteil am Mehrerlös, der an den Leasingnehmer geht */
  surplusSharePct: z.number().min(0).max(1).default(0.75),
  expectedReturnDamages: z.number().nonnegative().default(0),
  endOption: z.enum(['return', 'buy']).default('return'),
  purchaseOptionPrice: z.number().nonnegative().default(0),
});
export type AcquisitionLease = z.infer<typeof AcquisitionLeaseSchema>;

export const AcquisitionComparisonSchema = z.object({
  assetName: z.string().default('Fahrzeug'),
  startDate: IsoDateSchema,
  /** Betrachtungszeitraum = Leasinglaufzeit */
  horizonMonths: z.number().int().min(6).max(120).default(48),
  /** Brutto-Listenpreis (Basis für Restwerte und Leasingkalkulation) */
  listPrice: z.number().nonnegative(),
  /** Tatsächlicher Kaufpreis nach Rabatt (brutto) */
  purchasePrice: z.number().nonnegative(),
  annualKm: z.number().nonnegative().default(15000),
  valueModel: AssetValueModelSchema.prefault({}),
  /** Kalkulationszins für gebundenes bzw. frei werdendes Kapital (nach Steuern). Leer = Guthabenzins nach Abgeltungssteuer aus dem Liquiditätsprofil */
  opportunityRate: z.number().min(0).max(0.3).optional(),
  tax: AcquisitionTaxSchema.prefault({}),
  cash: z.object({ enabled: z.boolean().default(true) }).prefault({}),
  financed: AcquisitionFinancedSchema.prefault({}),
  lease: AcquisitionLeaseSchema.prefault({}),
  costs: z.array(AcquisitionCostItemSchema).default([]),
});
export type AcquisitionComparison = z.infer<typeof AcquisitionComparisonSchema>;

export const FinancingProjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z
    .enum(['real_estate', 'vehicle', 'modernization', 'private', 'business'])
    .default('real_estate'),
  description: z.string().default(''),
  purchasePrice: z.number().nonnegative().optional(),
  currentPropertyValue: z.number().nonnegative().optional(),
  lendingValue: z.number().nonnegative().optional(),
  equityUsed: z.number().nonnegative().optional(),
  monthlyBudget: z.number().nonnegative().optional(),
  targetDebtFreeDate: IsoDateSchema.optional(),
  loans: z.array(LoanSchema).default([]),
  liquidity: LiquidityProfileSchema.default(() => LiquidityProfileSchema.parse({})),
  scenarios: z.array(ScenarioSchema).default([]),
  acquisition: AcquisitionComparisonSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FinancingProject = z.infer<typeof FinancingProjectSchema>;

export const EngineSettingsSchema = z.object({
  interestConvention: InterestConventionSchema.default('monthly_12'),
  roundingMode: RoundingModeSchema.default('half_up'),
  theme: z.enum(['light', 'dark', 'system']).default('light'),
  maxHorizonMonths: z.number().int().min(12).max(960).default(600),
});
export type EngineSettings = z.infer<typeof EngineSettingsSchema>;

export const ExportBundleSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  exportedAt: z.string(),
  app: z.literal('web-kreditrechner'),
  settings: EngineSettingsSchema.optional(),
  projects: z.array(FinancingProjectSchema),
});
export type ExportBundle = z.infer<typeof ExportBundleSchema>;

export interface SchedulePeriod {
  periodIndex: number;
  date: string;
  loanId: string;
  openingBalance: number;
  nominalRate: number;
  interest: number;
  regularRepayment: number;
  specialRepayment: number;
  fees: number;
  totalPayment: number;
  closingBalance: number;
  cumulativeRepayment: number;
  cumulativeInterest: number;
  cumulativePayments: number;
  isGracePeriod: boolean;
  isSimulated: boolean;
  isNegativeAmortization: boolean;
  bankSnapshotApplied?: boolean;
  bankSnapshotDeviation?: number;
  eventLabels: string[];
}

export interface LoanScheduleResult {
  loanId: string;
  loanName: string;
  periods: SchedulePeriod[];
  totalInterest: number;
  totalRepayment: number;
  totalSpecialRepayment: number;
  totalFees: number;
  totalPayments: number;
  payoffDate: string | null;
  remainingBalanceAtEnd: number;
  isFullyPaidOff: boolean;
  insufficientPaymentWarning: boolean;
  bankSnapshotDeviation?: {
    date: string;
    modeledBalance: number;
    bankBalance: number;
    difference: number;
  };
  derivedFields: Record<string, DataQuality>;
}

export interface ProjectTimelinePoint {
  date: string;
  totalBalance: number;
  totalMonthlyPayment: number;
  monthlyInterest: number;
  monthlyRepayment: number;
  specialRepayment: number;
  fees: number;
  cumulativeRepayment: number;
  cumulativeInterest: number;
  cumulativePayments: number;
  weightedNominalRate: number;
  activeLoanCount: number;
  loanBalances: Record<string, number>;
  isSimulated: boolean;
}

export interface ProjectScheduleResult {
  projectId: string;
  loanResults: Record<string, LoanScheduleResult>;
  timeline: ProjectTimelinePoint[];
  totalOriginalPrincipal: number;
  totalInterest: number;
  totalRepayment: number;
  totalFees: number;
  totalPayments: number;
  payoffDate: string | null;
  allEvents: Array<FinancingEvent & { loanId: string; loanName: string }>;
}

export interface StichtagSnapshot {
  date: string;
  totalOriginalPrincipal: number;
  remainingBalance: number;
  repaidCapital: number;
  paidInterestToDate: number;
  futureInterest: number;
  monthlyPayment: number;
  monthlyInterest: number;
  monthlyRepayment: number;
  weightedNominalRate: number;
  activeLoans: Array<{
    loanId: string;
    name: string;
    balance: number;
    nominalRate: number;
    monthlyPayment: number;
    monthlyInterest: number;
    monthlyRepayment: number;
    status: LoanStatus;
    fixedRateEndDate?: string;
    isSimulated: boolean;
  }>;
  nextEvent: (FinancingEvent & { loanId: string; loanName: string }) | null;
  nextFixedRateEnd: {
    loanId: string;
    loanName: string;
    date: string;
    balanceAtDate: number;
  } | null;
  payoffDate: string | null;
}
