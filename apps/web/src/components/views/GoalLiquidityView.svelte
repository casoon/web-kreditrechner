<script lang="ts">
import { CHART_TOKENS, yearlyPoints } from '../../lib/credit/display.ts';
import { formatDateDe, formatEur, formatPercent } from '../../lib/credit/format.ts';
import { simulateLiquidity } from '../../lib/credit/liquidity.ts';
import {
  solveCapitalByRateTable,
  solveCapitalForInterestCap,
  solveMaxAffordableRate,
  solveMonthlySavingsForCapital,
  solvePaymentForPayoffDate,
} from '../../lib/credit/solver.ts';
import type {
  FinancingProject,
  ProjectScheduleResult,
  StichtagSnapshot,
} from '../../lib/credit/types.ts';
import LineChart from '../ui/LineChart.svelte';

let {
  project,
  schedule,
  snapshot,
  stichtag,
  onUpdateProject,
}: {
  project: FinancingProject;
  schedule: ProjectScheduleResult;
  snapshot: StichtagSnapshot;
  stichtag: string;
  onUpdateProject: (next: FinancingProject) => void;
} = $props();

let subTab = $state<'goals' | 'liquidity'>('goals');

// Reverse Goal Parameters
let targetDate = $state('2033-01-01');
let targetRatePct = $state(4.0);
let maxMonthlyInterest = $state(336.75);
let targetPayoffDate = $state('2048-12-31');
let budgetForMaxRate = $state(1100);
let maxRateHorizonYears = $state(20);

// Liquidity Parameters (bound to project.liquidity)
let availLiquidity = $state(project.liquidity.availableLiquidity);
let monthlySavings = $state(project.liquidity.monthlySavings);
let savingsRatePct = $state(Number((project.liquidity.savingsInterestRate * 100).toFixed(2)));
let investRatePct = $state(Number((project.liquidity.investmentReturnRate * 100).toFixed(2)));
let taxRatePct = $state(Number((project.liquidity.capitalGainsTaxRate * 100).toFixed(3)));
let taxAllowance = $state(project.liquidity.taxAllowanceAnnual);
let minReserve = $state(project.liquidity.minimumReserve);
let loanTaxDeductible = $state(project.liquidity.loanInterestTaxDeductible);
let liquiditySavedMsg = $state('');

const expectedBalanceAtTarget = $derived.by(() => {
  const before = schedule.timeline.filter((pt) => pt.date <= targetDate);
  return before.length > 0
    ? (before[before.length - 1]?.totalBalance ?? snapshot.remainingBalance)
    : snapshot.remainingBalance;
});

const interestCapGoal = $derived(
  solveCapitalForInterestCap({
    expectedBalance: expectedBalanceAtTarget,
    targetNominalRate: targetRatePct / 100,
    maxMonthlyInterest,
  })
);

const capitalByRateRows = $derived(
  solveCapitalByRateTable({
    expectedBalance: expectedBalanceAtTarget,
    maxMonthlyInterest,
  })
);

const maxCapitalBar = $derived(
  Math.max(1, ...capitalByRateRows.map((r) => r.requiredExtraCapital))
);

const savingsGoal = $derived(
  solveMonthlySavingsForCapital({
    startDate: stichtag,
    targetDate,
    requiredCapital: interestCapGoal.requiredExtraCapital,
    availableCapital: availLiquidity,
    minimumReserve: minReserve,
    netSavingsAnnualRate: (savingsRatePct / 100) * (1 - taxRatePct / 100),
  })
);

const payoffPaymentGoal = $derived(
  solvePaymentForPayoffDate({
    balance: expectedBalanceAtTarget,
    nominalRate: targetRatePct / 100,
    startDate: targetDate,
    targetPayoffDate,
  })
);

const maxRateGoal = $derived(
  solveMaxAffordableRate({
    balance: expectedBalanceAtTarget,
    monthlyBudget: budgetForMaxRate,
    startDate: targetDate,
    maxMonths: maxRateHorizonYears * 12,
  })
);

const effectiveLiquidityProfile = $derived({
  ...project.liquidity,
  availableLiquidity: availLiquidity,
  monthlySavings,
  savingsInterestRate: savingsRatePct / 100,
  investmentReturnRate: investRatePct / 100,
  capitalGainsTaxRate: taxRatePct / 100,
  taxAllowanceAnnual: taxAllowance,
  minimumReserve: minReserve,
  loanInterestTaxDeductible: loanTaxDeductible,
});

const liquiditySim = $derived(
  simulateLiquidity({
    profile: effectiveLiquidityProfile,
    startDate: stichtag,
    horizonMonths: 120,
    comparisonLoanRate: targetRatePct / 100,
  })
);

const liquidityChart = $derived.by(() => {
  const pts = yearlyPoints(liquiditySim.timeline);
  return {
    labels: pts.map((p) => p.date.slice(0, 4)),
    series: [
      {
        name: 'Tagesgeld / sicher angespart',
        color: CHART_TOKENS.tilgung,
        values: pts.map((p) => Math.round(p.savingsBalance)),
      },
      {
        name: 'Kapitalmarktanlage (erwartet)',
        color: CHART_TOKENS.szenario,
        values: pts.map((p) => Math.round(p.investmentBalance)),
      },
      {
        name: 'Einzahlungen kumuliert',
        color: CHART_TOKENS.muted,
        values: pts.map((p) => Math.round(p.cumulativeContributions)),
        dashed: true,
      },
    ],
  };
});

function saveLiquidityProfile(e: Event) {
  e.preventDefault();
  onUpdateProject({
    ...project,
    liquidity: effectiveLiquidityProfile,
  });
  liquiditySavedMsg = 'Liquiditätsprofil gespeichert.';
}
</script>

<section class="space-y-5" aria-labelledby="goals-heading">
  <div>
    <h1 id="goals-heading" class="text-2xl font-bold tracking-tight">
      {subTab === 'goals' ? 'Ziel: Zinsen auf heutigem Niveau halten' : 'Liquiditäts- und Anlagensimulator'}
    </h1>
    <p class="text-sm mt-0.5" style="color: var(--color-muted);">
      Vom Ziel rückwärts rechnen und sichere Zinsersparnis gegen erwartete Kapitalmarktrenditen abwägen.
    </p>
  </div>

  <!-- Sub-tabs -->
  <div class="flex flex-wrap gap-2 border-b pb-2" style="border-color: var(--color-line);">
    <button
      type="button"
      class="px-3 py-1.5 rounded-md text-sm font-medium cursor-pointer"
      style={subTab === 'goals' ? 'background-color: var(--color-tilgung); color: #fff;' : 'color: var(--color-muted);'}
      onclick={() => (subTab = 'goals')}
    >
      Zielplanung (Rückwärtsrechner)
    </button>
    <button
      type="button"
      class="px-3 py-1.5 rounded-md text-sm font-medium cursor-pointer"
      style={subTab === 'liquidity' ? 'background-color: var(--color-tilgung); color: #fff;' : 'color: var(--color-muted);'}
      onclick={() => (subTab = 'liquidity')}
    >
      Liquidität & Anlage
    </button>
  </div>

  {#if subTab === 'goals'}
    <!-- 3 KPI tiles -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
      <div class="fs-card p-4">
        <div class="text-xs font-medium" style="color: var(--color-muted);">Erwartete Restschuld</div>
        <div class="text-2xl font-bold tabular-nums mt-1">{formatEur(interestCapGoal.expectedBalance, 0)}</div>
        <div class="text-xs mt-1" style="color: var(--color-muted);">ohne zusätzliche Tilgung ({formatDateDe(targetDate)})</div>
      </div>

      <div class="fs-card p-4">
        <div class="text-xs font-medium" style="color: var(--color-muted);">Zielrestschuld</div>
        <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-tilgung);">
          {formatEur(interestCapGoal.targetBalance, 0)}
        </div>
        <div class="text-xs mt-1" style="color: var(--color-muted);">
          Zinsen etwa {formatEur(maxMonthlyInterest, 0)}/Monat bei {formatPercent(targetRatePct / 100)}
        </div>
      </div>

      <div class="fs-card p-4">
        <div class="text-xs font-medium" style="color: var(--color-muted);">Zusätzlicher Kapitalbedarf</div>
        <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-zinsen);">
          {formatEur(interestCapGoal.requiredExtraCapital, 0)}
        </div>
        <div class="text-xs mt-1" style="color: var(--color-muted);">
          {#if savingsGoal.feasible}
            Erforderliche Sparrate: {formatEur(savingsGoal.requiredMonthlySavings, 0)} / Monat
          {:else}
            {savingsGoal.reason}
          {/if}
        </div>
      </div>
    </div>

    <!-- Zielparameter + Kapitalbedarf nach Anschlusszins -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="lg:col-span-5 fs-card p-5 space-y-3.5">
        <h2 class="text-base font-semibold">Zielparameter</h2>
        <div>
          <label for="goal-date" class="block text-xs font-semibold mb-1">Gewünschter Stichtag</label>
          <input id="goal-date" type="date" class="fs-input" bind:value={targetDate} />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="goal-rate" class="block text-xs font-semibold mb-1">Sollzins am Ziel (%)</label>
            <input id="goal-rate" type="number" step="0.1" min="0" max="15" class="fs-input" bind:value={targetRatePct} />
          </div>
          <div>
            <label for="goal-max-int" class="block text-xs font-semibold mb-1">Max. Zinsen / Monat (€)</label>
            <input id="goal-max-int" type="number" step="10" min="0" class="fs-input" bind:value={maxMonthlyInterest} />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="goal-avail" class="block text-xs font-semibold mb-1">Vorhandenes Kapital (€)</label>
            <input id="goal-avail" type="number" step="500" min="0" class="fs-input" bind:value={availLiquidity} />
          </div>
          <div>
            <label for="goal-reserve" class="block text-xs font-semibold mb-1">Mindestreserve (€)</label>
            <input id="goal-reserve" type="number" step="500" min="0" class="fs-input" bind:value={minReserve} />
          </div>
        </div>
      </div>

      <div class="lg:col-span-7 fs-card p-5 space-y-3">
        <div>
          <h2 class="text-base font-semibold">Kapitalbedarf nach Anschlusszins</h2>
          <p class="text-xs" style="color: var(--color-muted);">
            Bei unveränderter maximaler Zinsbelastung ({formatEur(maxMonthlyInterest, 2)}/Monat)
          </p>
        </div>
        <div class="space-y-3 pt-1">
          {#each capitalByRateRows as row}
            {@const pct = Math.min(100, (row.requiredExtraCapital / maxCapitalBar) * 100)}
            {@const isSelected = Math.abs(row.nominalRate * 100 - targetRatePct) < 0.05}
            <div class="grid grid-cols-12 items-center gap-2 text-xs tabular-nums">
              <span class="col-span-2 font-semibold">{formatPercent(row.nominalRate)}</span>
              <div class="col-span-7 h-4 rounded-sm overflow-hidden" style="background-color: var(--color-input-bg);">
                <div
                  class="h-full rounded-sm"
                  style="width: {pct}%; background-color: {isSelected ? 'var(--color-tilgung)' : 'var(--color-szenario)'};"
                ></div>
              </div>
              <span class="col-span-3 text-right font-semibold">{formatEur(row.requiredExtraCapital, 0)}</span>
            </div>
          {/each}
        </div>
      </div>
    </div>

    <!-- Additional Reverse Solvers: Target Payoff Date & Max Affordable Rate -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="fs-card p-5 space-y-3">
        <h2 class="text-base font-semibold">Notwendige Rate für Wunsch-Entschuldung</h2>
        <div>
          <label for="goal-payoff" class="block text-xs font-semibold mb-1">Gewünschtes Entschuldungsdatum</label>
          <input id="goal-payoff" type="date" class="fs-input" bind:value={targetPayoffDate} />
        </div>
        {#if payoffPaymentGoal.feasible}
          <div class="p-3 rounded-md tabular-nums" style="background-color: var(--color-tilgung-soft);">
            <div class="text-xs" style="color: var(--color-muted);">Erforderliche Monatsrate ab {formatDateDe(targetDate)}</div>
            <div class="text-xl font-bold mt-0.5" style="color: var(--color-tilgung);">
              {formatEur(payoffPaymentGoal.requiredMonthlyPayment, 2)}
            </div>
          </div>
        {:else}
          <p class="text-xs" style="color: var(--color-danger);">{payoffPaymentGoal.reason}</p>
        {/if}
      </div>

      <div class="fs-card p-5 space-y-3">
        <h2 class="text-base font-semibold">Maximal tragbarer Anschlusszins</h2>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="goal-budget" class="block text-xs font-semibold mb-1">Monatsbudget (€)</label>
            <input id="goal-budget" type="number" step="50" min="0" class="fs-input" bind:value={budgetForMaxRate} />
          </div>
          <div>
            <label for="goal-horizon" class="block text-xs font-semibold mb-1">Max. Restlaufzeit (Jahre)</label>
            <input id="goal-horizon" type="number" min="1" max="40" class="fs-input" bind:value={maxRateHorizonYears} />
          </div>
        </div>
        {#if maxRateGoal.feasible}
          <div class="p-3 rounded-md tabular-nums" style="background-color: var(--color-szenario-soft);">
            <div class="text-xs" style="color: var(--color-muted);">Maximal möglicher Sollzins</div>
            <div class="text-xl font-bold mt-0.5" style="color: var(--color-szenario);">
              {formatPercent(maxRateGoal.maxNominalRate)}
            </div>
          </div>
        {:else}
          <p class="text-xs" style="color: var(--color-danger);">{maxRateGoal.reason}</p>
        {/if}
      </div>
    </div>
  {:else}
    <!-- Liquidity & Investment Simulator -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
      <div class="fs-card p-4">
        <div class="text-xs font-medium" style="color: var(--color-muted);">Break-even Anlagerendite (vor Steuern)</div>
        <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-zinsen);">
          {formatPercent(liquiditySim.breakEvenPreTaxReturn)}
        </div>
        <div class="text-xs mt-1" style="color: var(--color-muted);">
          vs. {formatPercent(targetRatePct / 100)} Kreditzins (sichere Zinsersparnis)
        </div>
      </div>

      <div class="fs-card p-4">
        <div class="text-xs font-medium" style="color: var(--color-muted);">Guthaben nach 10 Jahren (sicher)</div>
        <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-tilgung);">
          {formatEur(liquiditySim.finalSavingsBalance, 0)}
        </div>
        <div class="text-xs mt-1" style="color: var(--color-muted);">
          Frei über Reserve: {formatEur(liquiditySim.finalUsableLiquidity, 0)}
        </div>
      </div>

      <div class="fs-card p-4">
        <div class="text-xs font-medium" style="color: var(--color-muted);">Kapitalmarkt nach 10 J. (risikobehaftet)</div>
        <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-szenario);">
          {formatEur(liquiditySim.finalInvestmentBalance, 0)}
        </div>
        <div class="text-xs mt-1" style="color: var(--color-muted);">
          Nach Abgeltungssteuer & Pauschbetrag
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <form class="lg:col-span-5 fs-card p-5 space-y-3" onsubmit={saveLiquidityProfile}>
        <h2 class="text-base font-semibold">Liquiditäts- & Anlageparameter</h2>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="liq-avail" class="block text-xs font-semibold mb-1">Aktuelle Liquidität (€)</label>
            <input id="liq-avail" type="number" step="500" min="0" class="fs-input" bind:value={availLiquidity} />
          </div>
          <div>
            <label for="liq-sav" class="block text-xs font-semibold mb-1">Monatliche Sparrate (€)</label>
            <input id="liq-sav" type="number" step="50" min="0" class="fs-input" bind:value={monthlySavings} />
          </div>
          <div>
            <label for="liq-srate" class="block text-xs font-semibold mb-1">Guthabenzins (%)</label>
            <input id="liq-srate" type="number" step="0.1" min="0" max="15" class="fs-input" bind:value={savingsRatePct} />
          </div>
          <div>
            <label for="liq-irate" class="block text-xs font-semibold mb-1">Erw. Anlagerendite (%)</label>
            <input id="liq-irate" type="number" step="0.1" min="0" max="20" class="fs-input" bind:value={investRatePct} />
          </div>
          <div>
            <label for="liq-tax" class="block text-xs font-semibold mb-1">Kapitalertragssteuer (%)</label>
            <input id="liq-tax" type="number" step="0.1" min="0" max="50" class="fs-input" bind:value={taxRatePct} />
          </div>
          <div>
            <label for="liq-allow" class="block text-xs font-semibold mb-1">Sparerpauschbetrag (€/J.)</label>
            <input id="liq-allow" type="number" step="100" min="0" class="fs-input" bind:value={taxAllowance} />
          </div>
        </div>
        <label class="flex items-center gap-2 text-xs pt-1 cursor-pointer">
          <input type="checkbox" bind:checked={loanTaxDeductible} />
          <span>Darlehenszinsen sind steuerlich abzugsfähig (z. B. Vermietung)</span>
        </label>
        <div class="flex items-center justify-between pt-2">
          <span class="text-xs" style="color: var(--color-tilgung);">{liquiditySavedMsg}</span>
          <button type="submit" class="fs-btn-primary">Profil speichern</button>
        </div>
      </form>

      <div class="lg:col-span-7 space-y-4">
        <LineChart
          title="Liquiditäts- & Vermögensentwicklung (10 Jahre)"
          subtitle="Sicheres Ansparen vs. erwartete, risikobehaftete Kapitalmarktanlage"
          labels={liquidityChart.labels}
          series={liquidityChart.series}
          height={220}
        />
        <div class="fs-card p-4 text-xs" style="color: var(--color-muted);">
          <strong style="color: var(--color-ink);">Einordnung:</strong> {liquiditySim.recommendationNote}
        </div>
      </div>
    </div>
  {/if}
</section>
