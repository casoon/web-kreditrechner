import { type FinancingProject, FinancingProjectSchema } from './types.ts';

/**
 * Optional demo projects, kept strictly separate from the calculation engine.
 * The Eigenheim project uses the data from the financing report of 02.12.2026;
 * all other projects use invented figures.
 */
const NOW = '2026-12-02T09:00:00.000Z';

/**
 * Version of the demo data. Increase it whenever a demo project changes, so stored
 * copies in existing browsers are replaced on the next load (see `refreshDemoProjects`).
 */
export const DEMO_DATA_VERSION = 2;

function baseline(): FinancingProject['scenarios'] {
  return [
    {
      id: 'sc-baseline',
      name: 'Referenz',
      description: 'Vertragsstand ohne Änderungen.',
      color: '#087e70',
      isBaseline: true,
      loanOverrides: [],
      createdAt: NOW,
    },
  ];
}

/**
 * Eigenheim mit Hauptdarlehen, KfW 124 und getilgtem Privatdarlehen.
 * Eckdaten aus dem Finanzierungsreport vom 02.12.2026: Finanzierungsplan 2017,
 * Bank-Saldo Hauptdarlehen 31.12.2024, KfW-Saldo 30.06.2026.
 */
export function createDemoProject(): FinancingProject {
  return FinancingProjectSchema.parse({
    id: 'demo-eigenheim',
    name: 'Eigenheim mit KfW (Demo)',
    category: 'real_estate',
    description:
      'Kauf 2017: Hauptdarlehen mit Tilgung seit Dezember 2017, KfW 124 seit November 2019, Privatdarlehen bereits getilgt. KfW-Prolongation ab November 2027, Anschlussfinanzierung ab Januar 2033.',
    monthlyBudget: 1100,
    targetDebtFreeDate: '2049-12-31',
    loans: [
      {
        id: 'loan-hauptdarlehen',
        name: 'Hauptdarlehen',
        lender: 'Hausbank',
        type: 'annuity',
        status: 'active',
        historicalScheduleMode: 'full',
        principal: 215000,
        contractDate: '2017-10-04',
        repaymentStartDate: '2017-12-31',
        firstPaymentDate: '2017-12-31',
        nominalRate: 0.0202,
        initialRepaymentRate: 0.02,
        monthlyPayment: 720.25,
        fixedRateEndDate: '2032-12-31',
        paymentInterval: 'monthly',
        specialRepaymentRight: {
          enabled: true,
          maxAnnualPercent: 0.05,
        },
        bankSnapshot: {
          date: '2024-12-31',
          balance: 182284.42,
          sourceNote: 'Saldenmitteilung der Bank vom 25.02.2025',
        },
        events: [
          {
            id: 'ev-haupt-2033',
            type: 'prolongation',
            date: '2033-01-01',
            status: 'simulated',
            label: 'Anschlussfinanzierung 2033 (4,00 %)',
            newNominalRate: 0.04,
            newMonthlyPayment: 720.25,
          },
        ],
        provenance: {
          principal: 'confirmed',
          nominalRate: 'derived',
          monthlyPayment: 'confirmed',
          firstPaymentDate: 'derived',
          fixedRateEndDate: 'planned',
        },
      },
      {
        id: 'loan-kfw',
        name: 'KfW-Wohneigentum (124)',
        lender: 'KfW',
        type: 'kfw',
        status: 'active',
        historicalScheduleMode: 'full',
        principal: 50000,
        repaymentStartDate: '2019-11-30',
        firstPaymentDate: '2019-11-30',
        nominalRate: 0.015,
        monthlyPayment: 214.32,
        fixedRateEndDate: '2027-10-31',
        paymentInterval: 'monthly',
        bankSnapshot: {
          date: '2026-06-30',
          balance: 37235.56,
          sourceNote: 'KfW-Kontoauszug vom 30.09.2026 (Anfangssaldo 30.06.2026)',
        },
        events: [
          {
            id: 'ev-kfw-2027',
            type: 'prolongation',
            date: '2027-11-01',
            status: 'simulated',
            label: 'KfW-Prolongation (3,50 %)',
            newNominalRate: 0.035,
            newMonthlyPayment: 214.32,
            newFixedRateEndDate: '2032-12-31',
          },
          {
            id: 'ev-kfw-2033',
            type: 'prolongation',
            date: '2033-01-01',
            status: 'simulated',
            label: 'Gemeinsame Anschlussfinanzierung 2033 (4,00 %)',
            newNominalRate: 0.04,
            newMonthlyPayment: 214.32,
          },
        ],
        provenance: {
          principal: 'confirmed',
          nominalRate: 'derived',
          monthlyPayment: 'confirmed',
          firstPaymentDate: 'confirmed',
          fixedRateEndDate: 'confirmed',
        },
      },
      {
        id: 'loan-privat',
        name: 'Privatdarlehen',
        lender: 'Privat',
        type: 'private',
        status: 'paid_off',
        historicalScheduleMode: 'summary_only',
        principal: 15000,
        nominalRate: 0,
        monthlyPayment: 0,
        provenance: {
          principal: 'confirmed',
          status: 'confirmed',
        },
        note: 'Vollständig getilgt. Kein historischer Tilgungsplan hinterlegt.',
      },
    ],
    liquidity: {
      availableLiquidity: 18000,
      monthlySavings: 350,
      oneTimeIncomes: [],
      savingsInterestRate: 0.025,
      investmentReturnRate: 0.055,
      capitalGainsTaxRate: 0.26375,
      taxAllowanceAnnual: 1000,
      minimumReserve: 8000,
      inflationRate: 0.02,
      loanInterestTaxDeductible: false,
      marginalIncomeTaxRate: 0.35,
    },
    scenarios: [
      {
        id: 'sc-baseline',
        name: 'Referenz (4,00 % ab 2033)',
        description:
          'KfW ab November 2027 mit 3,50 %, gemeinsame Anschlussfinanzierung ab 2033 mit 4,00 %.',
        color: '#087e70',
        isBaseline: true,
        loanOverrides: [],
        createdAt: NOW,
      },
      {
        id: 'sc-optimistic',
        name: 'Optimistisch (2,50 % ab 2033)',
        description: 'Günstigere Zinsentwicklung ab 2033 bei gleicher Monatsrate.',
        color: '#496e91',
        isBaseline: false,
        loanOverrides: [
          {
            loanId: 'loan-hauptdarlehen',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-sc-optimistic-haupt-2033',
                type: 'prolongation',
                date: '2033-01-01',
                status: 'simulated',
                label: 'Anschluss 2033 (2,50 %)',
                newNominalRate: 0.025,
                newMonthlyPayment: 720.25,
              },
            ],
          },
          {
            loanId: 'loan-kfw',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-sc-optimistic-kfw-2027',
                type: 'prolongation',
                date: '2027-11-01',
                status: 'simulated',
                label: 'KfW-Prolongation (3,50 %)',
                newNominalRate: 0.035,
                newMonthlyPayment: 214.32,
                newFixedRateEndDate: '2032-12-31',
              },
              {
                id: 'ev-sc-optimistic-kfw-2033',
                type: 'prolongation',
                date: '2033-01-01',
                status: 'simulated',
                label: 'Anschluss 2033 (2,50 %)',
                newNominalRate: 0.025,
                newMonthlyPayment: 214.32,
              },
            ],
          },
        ],
        createdAt: NOW,
      },
      {
        id: 'sc-pessimistic',
        name: 'Pessimistisch (5,00 % ab 2033)',
        description: 'Deutlich höherer Anschlusszins ab 2033 bei gleichbleibender Rate.',
        color: '#b66b29',
        isBaseline: false,
        loanOverrides: [
          {
            loanId: 'loan-hauptdarlehen',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-sc-pessimistic-haupt-2033',
                type: 'prolongation',
                date: '2033-01-01',
                status: 'simulated',
                label: 'Anschluss 2033 (5,00 %)',
                newNominalRate: 0.05,
                newMonthlyPayment: 720.25,
              },
            ],
          },
          {
            loanId: 'loan-kfw',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-sc-pessimistic-kfw-2027',
                type: 'prolongation',
                date: '2027-11-01',
                status: 'simulated',
                label: 'KfW-Prolongation (3,50 %)',
                newNominalRate: 0.035,
                newMonthlyPayment: 214.32,
                newFixedRateEndDate: '2032-12-31',
              },
              {
                id: 'ev-sc-pessimistic-kfw-2033',
                type: 'prolongation',
                date: '2033-01-01',
                status: 'simulated',
                label: 'Anschluss 2033 (5,00 %)',
                newNominalRate: 0.05,
                newMonthlyPayment: 214.32,
              },
            ],
          },
        ],
        createdAt: NOW,
      },
    ],
    createdAt: NOW,
    updatedAt: NOW,
  });
}

/**
 * Neufinanzierung ab 01.01.2027 mit Konditionen vom Dezember 2026
 * (10 Jahre Zinsbindung um 4,0 %, KfW 124 um 4,5 %).
 */
function createHousePurchase2027Project(): FinancingProject {
  return FinancingProjectSchema.parse({
    id: 'demo-hauskauf-2027',
    name: 'Hauskauf ab 2027 (Demo)',
    category: 'real_estate',
    description:
      'Einfamilienhaus für 450.000 €, Start 01.01.2027 mit aktuellen Zinsen: Bankdarlehen 4,05 % und KfW 124 mit 4,47 % und einem tilgungsfreien Jahr.',
    purchasePrice: 450000,
    currentPropertyValue: 450000,
    equityUsed: 95000,
    monthlyBudget: 2200,
    targetDebtFreeDate: '2056-12-31',
    loans: [
      {
        id: 'loan-hauskauf-bank',
        name: 'Bankdarlehen',
        lender: 'Musterbank',
        type: 'annuity',
        status: 'planned',
        historicalScheduleMode: 'full',
        principal: 300000,
        contractDate: '2026-11-20',
        disbursementDate: '2027-01-01',
        firstPaymentDate: '2027-01-31',
        nominalRate: 0.0405,
        initialRepaymentRate: 0.02,
        monthlyPayment: 1512.5,
        fixedRateEndDate: '2036-12-31',
        paymentInterval: 'monthly',
        specialRepaymentRight: { enabled: true, maxAnnualPercent: 0.05 },
        events: [
          {
            id: 'ev-hauskauf-bank-2037',
            type: 'prolongation',
            date: '2037-01-01',
            status: 'simulated',
            label: 'Anschlussfinanzierung 2037 (4,50 %)',
            newNominalRate: 0.045,
            newMonthlyPayment: 1512.5,
          },
        ],
      },
      {
        id: 'loan-hauskauf-kfw',
        name: 'KfW-Wohneigentum (124)',
        lender: 'KfW',
        type: 'kfw',
        status: 'planned',
        historicalScheduleMode: 'full',
        principal: 100000,
        contractDate: '2026-11-20',
        disbursementDate: '2027-01-01',
        firstPaymentDate: '2027-01-31',
        repaymentStartDate: '2028-01-31',
        nominalRate: 0.0447,
        termMonths: 300,
        gracePeriodMonths: 12,
        payInterestDuringGrace: true,
        monthlyPayment: 566.74,
        fixedRateEndDate: '2036-12-31',
        paymentInterval: 'monthly',
        events: [
          {
            id: 'ev-hauskauf-kfw-2037',
            type: 'prolongation',
            date: '2037-01-01',
            status: 'simulated',
            label: 'KfW-Anschluss 2037 (4,50 %)',
            newNominalRate: 0.045,
            newMonthlyPayment: 566.74,
          },
        ],
      },
    ],
    liquidity: {
      availableLiquidity: 25000,
      monthlySavings: 400,
      oneTimeIncomes: [],
      savingsInterestRate: 0.02,
      investmentReturnRate: 0.055,
      capitalGainsTaxRate: 0.26375,
      taxAllowanceAnnual: 1000,
      minimumReserve: 15000,
      inflationRate: 0.02,
      loanInterestTaxDeductible: false,
      marginalIncomeTaxRate: 0.35,
    },
    scenarios: baseline(),
    createdAt: NOW,
    updatedAt: NOW,
  });
}

function createApartmentProject(): FinancingProject {
  return FinancingProjectSchema.parse({
    id: 'demo-wohnung',
    name: 'Eigentumswohnung als Kapitalanlage (Demo)',
    category: 'real_estate',
    description: 'Vermietete Zweizimmerwohnung mit einem Annuitätendarlehen und Anschluss 2032.',
    purchasePrice: 210000,
    currentPropertyValue: 228000,
    lendingValue: 168000,
    equityUsed: 42000,
    monthlyBudget: 900,
    targetDebtFreeDate: '2047-12-31',
    loans: [
      {
        id: 'loan-wohnung',
        name: 'Annuitätendarlehen Wohnung',
        lender: 'Musterbank',
        type: 'annuity',
        status: 'active',
        principal: 168000,
        contractDate: '2022-03-01',
        disbursementDate: '2022-04-01',
        firstPaymentDate: '2022-05-31',
        nominalRate: 0.0385,
        initialRepaymentRate: 0.02,
        monthlyPayment: 819,
        fixedRateEndDate: '2032-04-30',
        paymentInterval: 'monthly',
        specialRepaymentRight: { enabled: true, maxAnnualPercent: 0.05 },
        events: [
          {
            id: 'ev-wohnung-2032',
            type: 'prolongation',
            date: '2032-05-01',
            status: 'simulated',
            label: 'Anschlussfinanzierung 2032 (4,00 %)',
            newNominalRate: 0.04,
            newMonthlyPayment: 819,
          },
        ],
      },
    ],
    liquidity: {
      availableLiquidity: 25000,
      monthlySavings: 500,
      oneTimeIncomes: [],
      savingsInterestRate: 0.025,
      investmentReturnRate: 0.055,
      capitalGainsTaxRate: 0.26375,
      taxAllowanceAnnual: 1000,
      minimumReserve: 12000,
      inflationRate: 0.02,
      loanInterestTaxDeductible: true,
      marginalIncomeTaxRate: 0.35,
    },
    scenarios: baseline(),
    createdAt: NOW,
    updatedAt: NOW,
  });
}

function createCarProject(): FinancingProject {
  return FinancingProjectSchema.parse({
    id: 'demo-fahrzeug',
    name: 'Neuwagen mit Ratenkredit (Demo)',
    category: 'vehicle',
    description: 'Kompaktwagen, 60 Monate Laufzeit, feste Rate.',
    purchasePrice: 38500,
    equityUsed: 8500,
    monthlyBudget: 650,
    targetDebtFreeDate: '2030-09-30',
    loans: [
      {
        id: 'loan-fahrzeug',
        name: 'Ratenkredit Fahrzeug',
        lender: 'Musterbank',
        type: 'installment',
        status: 'active',
        principal: 30000,
        contractDate: '2025-09-15',
        disbursementDate: '2025-09-30',
        firstPaymentDate: '2025-10-31',
        nominalRate: 0.0549,
        termMonths: 60,
        monthlyPayment: 572.7,
        paymentInterval: 'monthly',
        specialRepaymentRight: { enabled: true, maxAnnualPercent: 1 },
      },
    ],
    liquidity: {
      availableLiquidity: 9000,
      monthlySavings: 300,
      oneTimeIncomes: [],
      savingsInterestRate: 0.025,
      investmentReturnRate: 0.055,
      capitalGainsTaxRate: 0.26375,
      taxAllowanceAnnual: 1000,
      minimumReserve: 5000,
      inflationRate: 0.02,
      loanInterestTaxDeductible: false,
      marginalIncomeTaxRate: 0.3,
    },
    scenarios: baseline(),
    createdAt: NOW,
    updatedAt: NOW,
  });
}

function createModernizationProject(): FinancingProject {
  return FinancingProjectSchema.parse({
    id: 'demo-sanierung',
    name: 'Heizungstausch und Photovoltaik (Demo)',
    category: 'modernization',
    description: 'Energetische Modernisierung mit KfW-Darlehen und ergänzendem Ratenkredit.',
    purchasePrice: 48000,
    equityUsed: 0,
    monthlyBudget: 650,
    targetDebtFreeDate: '2034-08-31',
    loans: [
      {
        id: 'loan-sanierung-kfw',
        name: 'KfW-Darlehen Heizung',
        lender: 'KfW',
        type: 'kfw',
        status: 'active',
        principal: 30000,
        contractDate: '2024-06-10',
        firstPaymentDate: '2024-09-30',
        nominalRate: 0.0215,
        monthlyPayment: 340,
        fixedRateEndDate: '2034-08-31',
        paymentInterval: 'monthly',
      },
      {
        id: 'loan-sanierung-rate',
        name: 'Ratenkredit Photovoltaik',
        lender: 'Musterbank',
        type: 'installment',
        status: 'active',
        principal: 18000,
        contractDate: '2024-06-10',
        firstPaymentDate: '2024-07-31',
        nominalRate: 0.0679,
        termMonths: 84,
        monthlyPayment: 262.9,
        paymentInterval: 'monthly',
      },
    ],
    liquidity: {
      availableLiquidity: 14000,
      monthlySavings: 250,
      oneTimeIncomes: [],
      savingsInterestRate: 0.025,
      investmentReturnRate: 0.055,
      capitalGainsTaxRate: 0.26375,
      taxAllowanceAnnual: 1000,
      minimumReserve: 6000,
      inflationRate: 0.02,
      loanInterestTaxDeductible: false,
      marginalIncomeTaxRate: 0.3,
    },
    scenarios: baseline(),
    createdAt: NOW,
    updatedAt: NOW,
  });
}

/** Five example financings: house (reference data), house purchase 2027, rental apartment, car, modernization. */
export function createDemoProjects(): FinancingProject[] {
  return [
    createDemoProject(),
    createHousePurchase2027Project(),
    createApartmentProject(),
    createCarProject(),
    createModernizationProject(),
  ];
}

/**
 * Replaces stored demo projects with the current ones when the stored demo data version
 * is outdated and adds demos that did not exist yet. User projects stay untouched.
 */
export function refreshDemoProjects(
  stored: FinancingProject[],
  storedVersion: number | undefined
): { projects: FinancingProject[]; replaced: FinancingProject[] } {
  if (storedVersion === DEMO_DATA_VERSION) return { projects: stored, replaced: [] };
  const demos = createDemoProjects();
  const demoIds = new Set(demos.map((d) => d.id));
  const userProjects = stored.filter((p) => !demoIds.has(p.id));
  return { projects: [...demos, ...userProjects], replaced: demos };
}
