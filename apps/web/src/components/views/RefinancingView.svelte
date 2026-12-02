<script lang="ts">
import { formatDateDe, formatEur, formatPercent, formatYears } from '../../lib/credit/format.ts';
import {
  REFINANCING_KIND_LABELS,
  REFINANCING_MODE_LABELS,
  type RefinancingKind,
  type RefinancingMode,
  simulateRefinancing,
} from '../../lib/credit/refinancing.ts';
import type { FinancingProject, ProjectScheduleResult } from '../../lib/credit/types.ts';
import StackedBar from '../ui/StackedBar.svelte';

let {
  project,
  schedule,
  onUpdateProject,
}: {
  project: FinancingProject;
  schedule: ProjectScheduleResult;
  onUpdateProject: (next: FinancingProject) => void;
} = $props();

const eligibleLoans = $derived(project.loans.filter((l) => l.status !== 'paid_off'));
let selectedLoanId = $state<string>('');

const activeLoan = $derived(
  eligibleLoans.find((l) => l.id === selectedLoanId) ??
    eligibleLoans.find((l) => l.type === 'kfw') ??
    eligibleLoans[0]
);

let kind = $state<RefinancingKind>('prolongation');
let mode = $state<RefinancingMode>('keep_payment');
let newRatePct = $state(3.5);
let forwardSpreadPct = $state(0.2);
let fixedMonths = $state(62);
let oneTimeRedemption = $state(0);
let refinancingFees = $state(0);
let customPayment = $state(214.32);
let targetPayoffDate = $state('2045-12-31');
let horizonCheckDate = $state('2032-12-31');
let savedNotice = $state('');

const loanContext = $derived.by(() => {
  if (!activeLoan) {
    return {
      refinanceDate: '2027-11-01',
      balanceAtDate: 0,
      previousRate: 0,
      previousPayment: 0,
      previousPayoffDate: null as string | null,
    };
  }
  const fixedEnd = activeLoan.fixedRateEndDate ?? '2027-10-31';
  const res = schedule.loanResults[activeLoan.id];
  const untilEnd = res?.periods.filter((p) => p.date <= fixedEnd) ?? [];
  const lastPeriod = untilEnd[untilEnd.length - 1];
  return {
    refinanceDate: fixedEnd,
    balanceAtDate: lastPeriod?.closingBalance ?? activeLoan.principal,
    previousRate: lastPeriod?.nominalRate ?? activeLoan.nominalRate ?? 0,
    previousPayment: activeLoan.monthlyPayment ?? 0,
    previousPayoffDate: res?.payoffDate ?? null,
  };
});

$effect(() => {
  if (loanContext.previousPayment > 0) {
    customPayment = loanContext.previousPayment;
  }
});

const simulation = $derived(
  simulateRefinancing({
    kind,
    mode,
    refinanceDate: loanContext.refinanceDate,
    balanceAtDate: loanContext.balanceAtDate,
    previousNominalRate: loanContext.previousRate,
    previousMonthlyPayment: loanContext.previousPayment,
    previousPayoffDate: loanContext.previousPayoffDate,
    newNominalRate: newRatePct / 100,
    forwardSpread: forwardSpreadPct / 100,
    fixedRateMonths: fixedMonths,
    oneTimeRedemption,
    refinancingFees,
    desiredMonthlyPayment: customPayment,
    targetPayoffDate,
    horizonCheckDate,
  })
);

function saveAsEvent() {
  if (!activeLoan) return;
  const updatedLoans = project.loans.map((loan) => {
    if (loan.id !== activeLoan.id) return loan;
    const filtered = loan.events.filter((ev) => ev.date !== simulation.generatedEvent.date);
    return { ...loan, events: [...filtered, simulation.generatedEvent] };
  });
  onUpdateProject({ ...project, loans: updatedLoans });
  savedNotice = 'Anschlussfinanzierung als simuliertes Ereignis gespeichert.';
}
</script>

<section class="space-y-5" aria-labelledby="refi-heading">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 id="refi-heading" class="text-2xl font-bold tracking-tight">
        {activeLoan ? `${activeLoan.name} verlängern oder ablösen` : 'Anschlussfinanzierung'}
      </h1>
      <p class="text-sm mt-0.5 tabular-nums" style="color: var(--color-muted);">
        Anschlussdatum: {formatDateDe(loanContext.refinanceDate)} · Restschuld: {formatEur(loanContext.balanceAtDate, 0)}
      </p>
    </div>

    {#if eligibleLoans.length > 1}
      <div class="flex items-center gap-2">
        <label for="refi-loan-select" class="text-xs font-semibold" style="color: var(--color-muted);">
          Darlehen:
        </label>
        <select
          id="refi-loan-select"
          class="fs-input !w-auto text-sm"
          value={activeLoan?.id ?? ''}
          onchange={(e) => {
            selectedLoanId = (e.currentTarget as HTMLSelectElement).value;
            savedNotice = '';
          }}
        >
          {#each eligibleLoans as loan}
            <option value={loan.id}>{loan.name}</option>
          {/each}
        </select>
      </div>
    {/if}
  </div>

  <!-- Two-column layout -->
  <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
    <!-- Left: Configuration -->
    <div class="lg:col-span-5 fs-card p-5 space-y-4">
      <h2 class="text-base font-semibold">Szenario konfigurieren</h2>

      <div>
        <label for="refi-kind" class="block text-xs font-semibold mb-1">Art der Anschlussfinanzierung</label>
        <select id="refi-kind" class="fs-input" bind:value={kind}>
          {#each Object.entries(REFINANCING_KIND_LABELS) as [k, label]}
            <option value={k}>{label}</option>
          {/each}
        </select>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label for="refi-rate" class="block text-xs font-semibold mb-1">Neuer Sollzins (%)</label>
          <input id="refi-rate" type="number" step="0.05" min="0" max="15" class="fs-input" bind:value={newRatePct} />
        </div>
        <div>
          <label for="refi-fixed" class="block text-xs font-semibold mb-1">Zinsbindung (Monate)</label>
          <input id="refi-fixed" type="number" step="1" min="0" max="360" class="fs-input" bind:value={fixedMonths} />
        </div>
      </div>

      {#if kind === 'forward'}
        <div>
          <label for="refi-spread" class="block text-xs font-semibold mb-1">Forward-Zinsaufschlag (%)</label>
          <input id="refi-spread" type="number" step="0.05" min="0" max="3" class="fs-input" bind:value={forwardSpreadPct} />
        </div>
      {/if}

      <div>
        <label for="refi-mode" class="block text-xs font-semibold mb-1">Berechnungsmodus</label>
        <select id="refi-mode" class="fs-input" bind:value={mode}>
          {#each Object.entries(REFINANCING_MODE_LABELS) as [k, label]}
            <option value={k}>{label}</option>
          {/each}
        </select>
      </div>

      {#if mode === 'target_payoff_date'}
        <div>
          <label for="refi-payoff-date" class="block text-xs font-semibold mb-1">Ziel-Entschuldungsdatum</label>
          <input id="refi-payoff-date" type="date" class="fs-input" bind:value={targetPayoffDate} />
        </div>
      {/if}

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label for="refi-redemption" class="block text-xs font-semibold mb-1">Einmalige Ablösung (€)</label>
          <input id="refi-redemption" type="number" step="500" min="0" max={loanContext.balanceAtDate} class="fs-input" bind:value={oneTimeRedemption} />
        </div>
        <div>
          <label for="refi-fees" class="block text-xs font-semibold mb-1">Anschlusskosten (€)</label>
          <input id="refi-fees" type="number" step="50" min="0" class="fs-input" bind:value={refinancingFees} />
        </div>
      </div>

      {#if mode === 'keep_payment' || mode === 'max_monthly_payment'}
        <div>
          <div class="flex justify-between text-xs font-semibold mb-1">
            <label for="refi-payment-slider">Monatliche Rate</label>
            <span class="tabular-nums">{formatEur(customPayment, 2)}</span>
          </div>
          <input
            id="refi-payment-slider"
            type="range"
            min={Math.max(50, Math.round(loanContext.previousPayment * 0.5))}
            max={Math.max(500, Math.round(loanContext.previousPayment * 2.5))}
            step="5"
            bind:value={customPayment}
            class="w-full accent-[#087e70] cursor-pointer"
          />
        </div>
      {/if}

      <div>
        <label for="refi-horizon" class="block text-xs font-semibold mb-1">Vergleichs-Stichtag</label>
        <input id="refi-horizon" type="date" class="fs-input" bind:value={horizonCheckDate} />
      </div>

      <button type="button" class="fs-btn-primary w-full" onclick={saveAsEvent}>
        Als Ereignis speichern
      </button>
      {#if savedNotice}
        <p class="text-xs font-medium" style="color: var(--color-tilgung);">{savedNotice}</p>
      {/if}
    </div>

    <!-- Right: Immediate Results -->
    <div class="lg:col-span-7 space-y-4">
      {#if simulation.insufficientPayment}
        <div
          class="p-4 rounded-lg text-sm font-medium"
          style="background-color: var(--color-danger-soft); color: var(--color-danger); border: 1px solid var(--color-danger);"
        >
          Warnung: Die gewählte Monatsrate ({formatEur(simulation.newMonthlyPayment)}) deckt die monatlichen Zinsen ({formatEur(simulation.newMonthlyInterest)}) nicht ab. Eine Tilgung findet nicht statt.
        </div>
      {/if}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div class="fs-card p-4">
          <div class="text-xs font-medium" style="color: var(--color-muted);">Zinsen / Monat</div>
          <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-zinsen);">
            {formatEur(simulation.newMonthlyInterest, 0)}
          </div>
          <div class="text-xs mt-1 tabular-nums" style="color: var(--color-muted);">
            vorher {formatEur(simulation.previousMonthlyInterest, 0)} ({simulation.monthlyInterestDelta >= 0 ? '+' : ''}{formatEur(simulation.monthlyInterestDelta, 0)})
          </div>
        </div>

        <div class="fs-card p-4">
          <div class="text-xs font-medium" style="color: var(--color-muted);">Tilgung / Monat</div>
          <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-tilgung);">
            {formatEur(simulation.newMonthlyRepayment, 0)}
          </div>
          <div class="text-xs mt-1 tabular-nums" style="color: var(--color-muted);">
            vorher {formatEur(simulation.previousMonthlyRepayment, 0)} ({simulation.monthlyRepaymentDelta >= 0 ? '+' : ''}{formatEur(simulation.monthlyRepaymentDelta, 0)})
          </div>
        </div>
      </div>

      <div class="fs-card p-5 space-y-4">
        <h2 class="text-base font-semibold">Ratenaufteilung am Anschlussdatum</h2>
        <StackedBar
          label="Bisher · {formatPercent(loanContext.previousRate)}"
          interest={simulation.previousMonthlyInterest}
          repayment={simulation.previousMonthlyRepayment}
        />
        <StackedBar
          label="Neu · {formatPercent(simulation.effectiveNominalRate)}"
          interest={simulation.newMonthlyInterest}
          repayment={simulation.newMonthlyRepayment}
        />
        <div class="flex items-center gap-4 text-xs" style="color: var(--color-muted);">
          <span class="inline-flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-sm inline-block" style="background-color: var(--color-zinsen);"></span>
            Zinsen
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-sm inline-block" style="background-color: var(--color-tilgung);"></span>
            Tilgung
          </span>
        </div>
      </div>

      <div class="fs-card p-5 space-y-2.5 text-sm tabular-nums">
        <h2 class="text-base font-semibold mb-2">Ergebnis zum {formatDateDe(horizonCheckDate)}</h2>
        <div class="flex justify-between">
          <span style="color: var(--color-muted);">Verbleibende Restschuld</span>
          <strong>{simulation.balanceAtHorizon !== null ? formatEur(simulation.balanceAtHorizon, 0) : '—'}</strong>
        </div>
        <div class="flex justify-between">
          <span style="color: var(--color-muted);">Neue Monatsrate</span>
          <strong>{formatEur(simulation.newMonthlyPayment, 2)}</strong>
        </div>
        <div class="flex justify-between">
          <span style="color: var(--color-muted);">Restlaufzeit ab Anschluss</span>
          <strong>{simulation.remainingMonths !== null ? formatYears(simulation.remainingMonths) : 'Nicht tilgbar'}</strong>
        </div>
        <div class="flex justify-between">
          <span style="color: var(--color-muted);">Voraussichtliche Entschuldung</span>
          <strong>{formatDateDe(simulation.payoffDate)}</strong>
        </div>
        <div class="flex justify-between pt-2" style="border-top: 1px solid var(--color-line);">
          <span style="color: var(--color-muted);">Gesamte zukünftige Zinskosten</span>
          <strong style="color: var(--color-zinsen);">{formatEur(simulation.totalFutureInterest, 0)}</strong>
        </div>
      </div>
    </div>
  </div>
</section>
