import { type FinancingProject, FinancingProjectSchema } from './types.ts';

/**
 * Optional fictitious demo projects (invented figures, no real financing data).
 * Kept strictly separate from the calculation engine.
 */
const NOW = '2026-12-02T09:00:00.000Z';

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

export function createDemoProject(): FinancingProject {
  const now = '2026-12-02T09:00:00.000Z';

  return FinancingProjectSchema.parse({
    id: 'demo-eigenheim',
    name: 'Eigenheim (Demo)',
    category: 'real_estate',
    description:
      'Referenzprojekt mit Hauptdarlehen, KfW-Wohneigentum und bereits getilgtem Privatdarlehen.',
    purchasePrice: 295000,
    currentPropertyValue: 340000,
    lendingValue: 240000,
    equityUsed: 55000,
    monthlyBudget: 1100,
    targetDebtFreeDate: '2049-12-31',
    loans: [
      {
        id: 'loan-hauptdarlehen',
        name: 'Hauptdarlehen',
        lender: 'Musterbank',
        type: 'annuity',
        status: 'active',
        historicalScheduleMode: 'full',
        principal: 180000,
        contractDate: '2019-03-12',
        disbursementDate: '2019-05-15',
        repaymentStartDate: '2019-06-30',
        firstPaymentDate: '2019-06-30',
        nominalRate: 0.0165,
        initialRepaymentRate: 0.025,
        monthlyPayment: 622.5,
        fixedRateEndDate: '2034-05-31',
        paymentInterval: 'monthly',
        specialRepaymentRight: {
          enabled: true,
          maxAnnualPercent: 0.05,
        },
        events: [
          {
            id: 'ev-haupt-2034',
            type: 'prolongation',
            date: '2034-06-01',
            status: 'simulated',
            label: 'Anschlussfinanzierung 2034 (4,00 %)',
            newNominalRate: 0.04,
            newMonthlyPayment: 622.5,
          },
        ],
        provenance: {
          principal: 'confirmed',
          nominalRate: 'derived',
          firstPaymentDate: 'derived',
          fixedRateEndDate: 'derived',
        },
      },
      {
        id: 'loan-kfw',
        name: 'KfW-Wohneigentum',
        lender: 'KfW',
        type: 'kfw',
        status: 'active',
        historicalScheduleMode: 'full',
        principal: 40000,
        contractDate: '2019-03-12',
        repaymentStartDate: '2021-06-30',
        firstPaymentDate: '2021-06-30',
        nominalRate: 0.012,
        monthlyPayment: 180.0,
        fixedRateEndDate: '2029-05-31',
        paymentInterval: 'monthly',
        events: [
          {
            id: 'ev-kfw-2029',
            type: 'prolongation',
            date: '2029-06-01',
            status: 'simulated',
            label: 'KfW-Prolongation (3,50 %)',
            newNominalRate: 0.035,
            newMonthlyPayment: 180.0,
            newFixedRateEndDate: '2034-05-31',
          },
          {
            id: 'ev-kfw-2034',
            type: 'prolongation',
            date: '2034-06-01',
            status: 'simulated',
            label: 'Gemeinsame Anschlussfinanzierung 2034 (4,00 %)',
            newNominalRate: 0.04,
            newMonthlyPayment: 180.0,
          },
        ],
        provenance: {
          principal: 'confirmed',
          nominalRate: 'derived',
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
        principal: 12000,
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
        name: 'Referenz (4,00 % ab 2034)',
        description:
          'KfW ab Juni 2029 mit 3,50 %, gemeinsame Anschlussfinanzierung ab 2034 mit 4,00 %.',
        color: '#087e70',
        isBaseline: true,
        loanOverrides: [],
        createdAt: now,
      },
      {
        id: 'sc-optimistic',
        name: 'Optimistisch (2,50 % ab 2034)',
        description: 'Günstigere Zinsentwicklung ab 2034 bei gleicher Monatsrate.',
        color: '#496e91',
        isBaseline: false,
        loanOverrides: [
          {
            loanId: 'loan-hauptdarlehen',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-opt-haupt-2034',
                type: 'prolongation',
                date: '2034-06-01',
                status: 'simulated',
                label: 'Anschluss 2034 (2,50 %)',
                newNominalRate: 0.025,
                newMonthlyPayment: 622.5,
              },
            ],
          },
          {
            loanId: 'loan-kfw',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-opt-kfw-2029',
                type: 'prolongation',
                date: '2029-06-01',
                status: 'simulated',
                label: 'KfW-Prolongation (3,50 %)',
                newNominalRate: 0.035,
                newMonthlyPayment: 180.0,
              },
              {
                id: 'ev-opt-kfw-2034',
                type: 'prolongation',
                date: '2034-06-01',
                status: 'simulated',
                label: 'Anschluss 2034 (2,50 %)',
                newNominalRate: 0.025,
                newMonthlyPayment: 180.0,
              },
            ],
          },
        ],
        createdAt: now,
      },
      {
        id: 'sc-pessimistic',
        name: 'Pessimistisch (5,00 % ab 2034)',
        description: 'Deutlich höherer Anschlusszins ab 2034 bei gleichbleibender Rate.',
        color: '#b66b29',
        isBaseline: false,
        loanOverrides: [
          {
            loanId: 'loan-hauptdarlehen',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-pess-haupt-2034',
                type: 'prolongation',
                date: '2034-06-01',
                status: 'simulated',
                label: 'Anschluss 2034 (5,00 %)',
                newNominalRate: 0.05,
                newMonthlyPayment: 622.5,
              },
            ],
          },
          {
            loanId: 'loan-kfw',
            replaceSimulatedEvents: true,
            extraEvents: [
              {
                id: 'ev-pess-kfw-2029',
                type: 'prolongation',
                date: '2029-06-01',
                status: 'simulated',
                label: 'KfW-Prolongation (3,50 %)',
                newNominalRate: 0.035,
                newMonthlyPayment: 180.0,
              },
              {
                id: 'ev-pess-kfw-2034',
                type: 'prolongation',
                date: '2034-06-01',
                status: 'simulated',
                label: 'Anschluss 2034 (5,00 %)',
                newNominalRate: 0.05,
                newMonthlyPayment: 180.0,
              },
            ],
          },
        ],
        createdAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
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

/** Four fictitious example financings: house, rental apartment, car, modernization. */
export function createDemoProjects(): FinancingProject[] {
  return [
    createDemoProject(),
    createApartmentProject(),
    createCarProject(),
    createModernizationProject(),
  ];
}
