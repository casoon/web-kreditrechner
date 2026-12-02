<script lang="ts">
import { yearlyPoints } from '../../lib/credit/display.ts';
import { formatDateDe, formatEur, formatPercent, formatYears } from '../../lib/credit/format.ts';
import { calculateInterestRiskAnalysis } from '../../lib/credit/risk.ts';
import { evaluateScenarios } from '../../lib/credit/scenario.ts';
import type {
  EngineSettings,
  FinancingProject,
  ProjectScheduleResult,
  Scenario,
  StichtagSnapshot,
} from '../../lib/credit/types.ts';
import LineChart from '../ui/LineChart.svelte';
import StackedBar from '../ui/StackedBar.svelte';

let {
  project,
  schedule,
  snapshot,
  stichtag,
  settings,
  onUpdateProject,
}: {
  project: FinancingProject;
  schedule: ProjectScheduleResult;
  snapshot: StichtagSnapshot;
  stichtag: string;
  settings: EngineSettings;
  onUpdateProject: (next: FinancingProject) => void;
} = $props();

let subTab = $state<'scenarios' | 'risk'>('scenarios');
let riskStartDate = $state('2033-01-31');
let riskPaymentOverride = $state<number>(0);

const balanceAtRiskDate = $derived.by(() => {
  const before = schedule.timeline.filter((pt) => pt.date <= riskStartDate);
  return before.length > 0
    ? (before[before.length - 1]?.totalBalance ?? snapshot.remainingBalance)
    : snapshot.remainingBalance;
});

const effectiveRiskPayment = $derived(
  riskPaymentOverride > 0 ? riskPaymentOverride : Math.max(100, snapshot.monthlyPayment)
);

const riskAnalysis = $derived(
  calculateInterestRiskAnalysis({
    balanceAtDate: balanceAtRiskDate,
    startDate: riskStartDate,
    currentMonthlyPayment: effectiveRiskPayment,
    baselineMonthlyInterest: snapshot.monthlyInterest,
    settings,
  })
);

const scenarioEvaluations = $derived(evaluateScenarios(project, stichtag, settings));

const scenarioChartData = $derived.by(() => {
  const allYears = new Set<string>();
  const perScenario = scenarioEvaluations.map((ev) => {
    const map = new Map<string, number>();
    for (const pt of yearlyPoints(ev.schedule.timeline)) {
      const y = pt.date.slice(0, 4);
      allYears.add(y);
      map.set(y, Math.round(pt.totalBalance));
    }
    return { scenario: ev.scenario, map };
  });
  const labels = [...allYears].sort();
  const series = perScenario.map(({ scenario, map }) => ({
    name: scenario.name,
    color: scenario.color,
    values: labels.map((y) => map.get(y) ?? 0),
  }));
  return { labels, series };
});

const featuredRiskRows = $derived(
  [0.025, 0.04, 0.05]
    .map((r) => riskAnalysis.matrix.find((row) => Math.abs(row.nominalRate - r) < 0.0001))
    .filter((r): r is NonNullable<typeof r> => r !== undefined)
);

function addCustomScenario() {
  const ratePct = 3.0 + project.scenarios.length * 0.5;
  const newScenario: Scenario = {
    id: `sc-${Date.now()}`,
    name: `Szenario ${ratePct.toFixed(2).replace('.', ',')} % ab 2033`,
    description: 'Manuell hinzugefügtes Zinsszenario (verändert Basisdaten nicht).',
    color: '#496e91',
    isBaseline: false,
    loanOverrides: project.loans
      .filter((l) => l.status !== 'paid_off')
      .map((l) => ({
        loanId: l.id,
        replaceSimulatedEvents: true,
        extraEvents: [
          {
            id: `ev-sc-${Date.now()}-${l.id}`,
            type: 'prolongation',
            date: '2033-01-01',
            status: 'simulated',
            label: `Anschluss (${ratePct.toFixed(2).replace('.', ',')} %)`,
            newNominalRate: ratePct / 100,
            newMonthlyPayment: l.monthlyPayment,
          },
        ],
      })),
    createdAt: new Date().toISOString(),
  };
  onUpdateProject({ ...project, scenarios: [...project.scenarios, newScenario] });
}

function removeScenario(id: string) {
  onUpdateProject({
    ...project,
    scenarios: project.scenarios.filter((s) => s.id !== id),
  });
}

function cellBg(level: 'low' | 'medium' | 'high' | 'critical'): string {
  if (level === 'low') return 'var(--color-tilgung-soft)';
  if (level === 'medium') return 'var(--color-szenario-soft)';
  if (level === 'high') return 'var(--color-zinsen-soft)';
  return 'var(--color-danger-soft)';
}
</script>

<section class="space-y-5" aria-labelledby="scenarios-heading">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 id="scenarios-heading" class="text-2xl font-bold tracking-tight">Szenarien und Zinsrisiko</h1>
      <p class="text-sm mt-0.5 tabular-nums" style="color: var(--color-muted);">
        Restschuld zum {formatDateDe(riskStartDate)}: {formatEur(balanceAtRiskDate, 0)} · Vergleichsrate {formatEur(effectiveRiskPayment, 2)}
      </p>
    </div>
    <button type="button" class="fs-btn-primary" onclick={addCustomScenario}>+ Szenario anlegen</button>
  </div>

  <!-- Sub-tabs -->
  <div class="flex flex-wrap gap-2 border-b pb-2" style="border-color: var(--color-line);">
    <button
      type="button"
      class="px-3 py-1.5 rounded-md text-sm font-medium cursor-pointer"
      style={subTab === 'scenarios' ? 'background-color: var(--color-tilgung); color: #fff;' : 'color: var(--color-muted);'}
      onclick={() => (subTab = 'scenarios')}
    >
      Szenarienvergleich
    </button>
    <button
      type="button"
      class="px-3 py-1.5 rounded-md text-sm font-medium cursor-pointer"
      style={subTab === 'risk' ? 'background-color: var(--color-tilgung); color: #fff;' : 'color: var(--color-muted);'}
      onclick={() => (subTab = 'risk')}
    >
      Zinsrisiko-Matrix & Heatmap
    </button>
  </div>

  <!-- 3 Featured interest cards -->
  <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
    {#each featuredRiskRows as row, idx}
      <div class="fs-card p-4">
        <div class="text-xs font-medium" style="color: var(--color-muted);">
          {formatPercent(row.nominalRate)} Sollzins
        </div>
        <div
          class="text-2xl font-bold tabular-nums mt-1"
          style="color: {idx === 0 ? 'var(--color-tilgung)' : 'var(--color-zinsen)'};"
        >
          {formatEur(row.monthlyInterest, 0)}
        </div>
        <div class="text-xs mt-1 tabular-nums" style="color: var(--color-muted);">
          Zinsen pro Monat · Tilgung {formatEur(row.monthlyRepayment, 0)}
        </div>
      </div>
    {/each}
  </div>

  {#if subTab === 'scenarios'}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="lg:col-span-7">
        <LineChart
          title="Restschuld nach Szenario"
          subtitle="Parallele Verlaufskurven — Szenarien verändern die Basisdaten nicht"
          labels={scenarioChartData.labels}
          series={scenarioChartData.series}
          highlightLabel={stichtag.slice(0, 4)}
        />
      </div>

      <div class="lg:col-span-5 fs-card p-5 space-y-4">
        <div>
          <h2 class="text-base font-semibold">Zinsen vs. Tilgung</h2>
          <p class="text-xs" style="color: var(--color-muted);">Gleiche Rate, unterschiedliche Zinslast</p>
        </div>
        <StackedBar
          label="Heute ({formatDateDe(stichtag)})"
          interest={snapshot.monthlyInterest}
          repayment={snapshot.monthlyRepayment}
        />
        {#each featuredRiskRows.slice(1) as row}
          <StackedBar
            label="{riskStartDate.slice(0, 4)} · {formatPercent(row.nominalRate)}"
            interest={row.monthlyInterest}
            repayment={row.monthlyRepayment}
          />
        {/each}
      </div>
    </div>

    <!-- Scenarios comparison table -->
    <div class="fs-card p-5 overflow-x-auto">
      <h2 class="text-base font-semibold mb-3">Szenarienvergleich (Stichtag {formatDateDe(stichtag)})</h2>
      <table class="w-full text-sm text-left border-collapse tabular-nums">
        <thead>
          <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);" class="text-xs">
            <th class="py-2 pr-3">Szenario</th>
            <th class="py-2 px-3 text-right">Restschuld</th>
            <th class="py-2 px-3 text-right">Gesamtzinsen</th>
            <th class="py-2 px-3 text-right">Δ Zinsen vs. Basis</th>
            <th class="py-2 px-3">Entschuldung</th>
            <th class="py-2 pl-3 text-right">Aktion</th>
          </tr>
        </thead>
        <tbody>
          {#each scenarioEvaluations as ev}
            <tr style="border-bottom: 1px solid var(--color-line);">
              <td class="py-2.5 pr-3 font-semibold">
                <span class="inline-flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full inline-block" style="background-color: {ev.scenario.color};"></span>
                  {ev.scenario.name}
                </span>
              </td>
              <td class="py-2.5 px-3 text-right">{formatEur(ev.snapshotAtStichtag.remainingBalance, 0)}</td>
              <td class="py-2.5 px-3 text-right">{formatEur(ev.schedule.totalInterest, 0)}</td>
              <td
                class="py-2.5 px-3 text-right font-medium"
                style="color: {ev.diffToBaseline.totalInterestDiff > 0 ? 'var(--color-zinsen)' : 'var(--color-tilgung)'};"
              >
                {ev.diffToBaseline.totalInterestDiff >= 0 ? '+' : ''}{formatEur(ev.diffToBaseline.totalInterestDiff, 0)}
              </td>
              <td class="py-2.5 px-3">{formatDateDe(ev.schedule.payoffDate)}</td>
              <td class="py-2.5 pl-3 text-right">
                {#if !ev.scenario.isBaseline}
                  <button
                    type="button"
                    class="text-xs underline cursor-pointer"
                    style="color: var(--color-danger);"
                    onclick={() => removeScenario(ev.scenario.id)}
                  >
                    Entfernen
                  </button>
                {:else}
                  <span class="text-xs" style="color: var(--color-muted);">Basis</span>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <!-- Zinsrisiko-Matrix & Heatmap -->
    <div class="fs-card p-5 space-y-4">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 class="text-base font-semibold">Zinsrisiko-Parameter & Kipppunkt</h2>
          <p class="text-xs mt-0.5" style="color: var(--color-muted);">
            Kipppunkt (Rate deckt nur noch Zinsen): <strong style="color: var(--color-danger);">{formatPercent(riskAnalysis.tippingPointRate)}</strong>
          </p>
        </div>
        <div class="flex flex-wrap gap-3">
          <div>
            <label for="risk-date" class="block text-xs font-semibold mb-1">Anschlussstichtag</label>
            <input id="risk-date" type="date" class="fs-input !w-auto text-xs" bind:value={riskStartDate} />
          </div>
          <div>
            <label for="risk-payment" class="block text-xs font-semibold mb-1">Vergleichsrate (€, 0 = aktuell)</label>
            <input id="risk-payment" type="number" step="25" min="0" class="fs-input !w-36 text-xs" bind:value={riskPaymentOverride} />
          </div>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-xs text-left border-collapse tabular-nums">
          <thead>
            <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);">
              <th class="py-2 pr-3">Sollzins</th>
              <th class="py-2 px-2 text-right">Zinsen / Monat</th>
              <th class="py-2 px-2 text-right">Tilgung / Monat</th>
              <th class="py-2 px-2 text-right">Rate für gl. Tilgung</th>
              <th class="py-2 px-2 text-right">Restlaufzeit</th>
              <th class="py-2 px-2 text-right">Weitere Zinsen</th>
              <th class="py-2 pl-2 text-right">Kapital für gl. Zinslast</th>
            </tr>
          </thead>
          <tbody>
            {#each riskAnalysis.matrix as row}
              <tr
                style="border-bottom: 1px solid var(--color-line); background-color: {row.rateInsufficient ? 'var(--color-danger-soft)' : 'transparent'};"
              >
                <td class="py-2 pr-3 font-semibold">{formatPercent(row.nominalRate)}</td>
                <td class="py-2 px-2 text-right">{formatEur(row.monthlyInterest, 0)}</td>
                <td class="py-2 px-2 text-right">
                  {row.rateInsufficient ? 'Nicht ausreichend' : formatEur(row.monthlyRepayment, 0)}
                </td>
                <td class="py-2 px-2 text-right">{formatEur(row.necessaryPaymentToKeepRepayment, 0)}</td>
                <td class="py-2 px-2 text-right">
                  {row.remainingMonths !== null ? formatYears(row.remainingMonths) : '∞'}
                </td>
                <td class="py-2 px-2 text-right">
                  {row.rateInsufficient ? '—' : formatEur(row.totalFutureInterest, 0)}
                </td>
                <td class="py-2 pl-2 text-right">{formatEur(row.extraCapitalForSameInterest, 0)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>

    <!-- Accessible Zinsrisiko-Heatmap -->
    <div class="fs-card p-5 overflow-x-auto">
      <h2 class="text-base font-semibold mb-1">Zinsrisiko-Heatmap (Restlaufzeit nach Zins × Monatsrate)</h2>
      <p class="text-xs mb-3" style="color: var(--color-muted);">
        Grün: &lt; 13 J. · Blau: 13–20 J. · Ocker: 20–30 J. · Rot: &gt; 30 J. oder Rate zu niedrig.
      </p>
      <table class="w-full text-xs text-center border-collapse tabular-nums">
        <thead>
          <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);">
            <th class="py-2 px-2 text-left">Sollzins \ Rate</th>
            {#each riskAnalysis.heatmapPayments as pay}
              <th class="py-2 px-2">{formatEur(pay, 0)}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each riskAnalysis.heatmapRates as rate}
            <tr style="border-bottom: 1px solid var(--color-line);">
              <td class="py-2 px-2 text-left font-semibold">{formatPercent(rate)}</td>
              {#each riskAnalysis.heatmapPayments as pay}
                {@const cell = riskAnalysis.heatmapCells.find(
                  (c) => c.nominalRate === rate && c.monthlyPayment === pay
                )}
                <td
                  class="py-2 px-2 font-medium"
                  style="background-color: {cell ? cellBg(cell.riskLevel) : 'transparent'};"
                >
                  {#if !cell || cell.insufficient}
                    Zu niedrig
                  {:else if cell.remainingMonths === null}
                    &gt; 50 J.
                  {:else}
                    {formatYears(cell.remainingMonths)}
                  {/if}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>
