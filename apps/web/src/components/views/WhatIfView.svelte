<script lang="ts">
import { untrack } from 'svelte';
import {
  formatDateDe,
  formatEur,
  formatMonthYearDe,
  formatPercent,
} from '../../lib/credit/format.ts';
import { addMonths, compareIsoDate } from '../../lib/credit/math.ts';
import type {
  EngineSettings,
  FinancingProject,
  ProjectScheduleResult,
} from '../../lib/credit/types.ts';
import {
  buildWhatIfScenario,
  simulateWhatIf,
  type WhatIfChanges,
} from '../../lib/credit/whatif.ts';
import LineChart from '../ui/LineChart.svelte';

let {
  project,
  schedule,
  stichtag,
  settings,
  onUpdateProject,
  onNavigate,
}: {
  project: FinancingProject;
  schedule: ProjectScheduleResult;
  stichtag: string;
  settings: EngineSettings;
  onUpdateProject: (next: FinancingProject) => void;
  onNavigate: (tab: string) => void;
} = $props();

const RATE_LABELS = ['Günstig', 'Mittel', 'Ungünstig'] as const;

function balanceAt(loanId: string, date: string): number {
  const periods = schedule.loanResults[loanId]?.periods ?? [];
  let balance = 0;
  for (const p of periods) {
    if (compareIsoDate(p.date, date) > 0) break;
    balance = p.closingBalance;
  }
  return balance;
}

const eligibleLoans = $derived(
  project.loans
    .filter((l) => l.status === 'active' || l.status === 'planned')
    .filter((l) => {
      const res = schedule.loanResults[l.id];
      return !res?.payoffDate || compareIsoDate(res.payoffDate, stichtag) > 0;
    })
);

let selectedLoanId = $state('');
const activeLoan = $derived(
  eligibleLoans.find((l) => l.id === selectedLoanId) ??
    [...eligibleLoans].sort((a, b) => balanceAt(b.id, stichtag) - balanceAt(a.id, stichtag))[0]
);

function roundRate(pct: number): number {
  return Math.max(0, Math.round(pct * 20) / 20);
}

const stichtagYear = $derived(Number(stichtag.slice(0, 4)));

let ratePcts = $state([3, 4, 5]);
let oneTimeAmount = $state(0);
let oneTimeDate = $state('');
let annualAmount = $state(0);
let annualFrom = $state(2027);
let annualTo = $state(2032);
let pauseEnabled = $state(false);
let pauseFrom = $state('');
let pauseMonths = $state(6);
let pausePayment = $state(0);
let savedNotice = $state('');

const activeLoanId = $derived(activeLoan?.id);

// Vorbelegung je Darlehen und Stichtag: angenommener Anschlusszins (oder aktueller Zins) ± 1 Prozentpunkt
$effect(() => {
  activeLoanId;
  stichtag;
  untrack(prefill);
});

function prefill() {
  const loan = activeLoan;
  if (!loan) return;
  const assumed = loan.events.find(
    (ev) =>
      ev.status === 'simulated' &&
      ev.newNominalRate !== undefined &&
      compareIsoDate(ev.date, stichtag) > 0
  )?.newNominalRate;
  const mid = roundRate((assumed ?? loan.nominalRate ?? 0.035) * 100);
  ratePcts = [roundRate(mid - 1), mid, roundRate(mid + 1)];

  const yearEnd = `${stichtagYear}-12-31`;
  oneTimeDate = compareIsoDate(yearEnd, stichtag) > 0 ? yearEnd : `${stichtagYear + 1}-12-31`;
  annualFrom = Number(oneTimeDate.slice(0, 4));
  annualTo = loan.fixedRateEndDate
    ? Math.max(annualFrom, Number(loan.fixedRateEndDate.slice(0, 4)))
    : annualFrom + 9;
  pauseFrom = addMonths(stichtag, 1);
  savedNotice = '';
}

const changes = $derived.by((): WhatIfChanges => {
  const c: WhatIfChanges = {};
  if ((Number(oneTimeAmount) || 0) > 0 && oneTimeDate) {
    c.oneTime = { date: oneTimeDate, amount: Number(oneTimeAmount) };
  }
  if ((Number(annualAmount) || 0) > 0 && annualTo >= annualFrom) {
    c.annual = { amount: Number(annualAmount), fromYear: annualFrom, toYear: annualTo };
  }
  if (pauseEnabled && pauseFrom && (Number(pauseMonths) || 0) > 0) {
    c.paymentChange = {
      from: pauseFrom,
      months: Number(pauseMonths),
      monthlyPayment: Math.max(0, Number(pausePayment) || 0),
    };
  }
  return c;
});

const hasChanges = $derived(Object.keys(changes).length > 0);

const result = $derived(
  activeLoan
    ? simulateWhatIf({
        loan: activeLoan,
        start: stichtag,
        followUpRates: ratePcts.map((p) => (Number(p) || 0) / 100),
        changes,
        settings,
      })
    : null
);

const right = $derived(activeLoan?.specialRepaymentRight);
const rightText = $derived.by(() => {
  if (!activeLoan || !right) return '';
  if (!right.enabled) return 'Für dieses Darlehen ist kein Sondertilgungsrecht hinterlegt.';
  const parts: string[] = [];
  if (right.maxAnnualPercent !== undefined) {
    parts.push(
      `${formatPercent(right.maxAnnualPercent)} der Darlehenssumme (${formatEur(activeLoan.principal * right.maxAnnualPercent, 0)})`
    );
  }
  if (right.maxAnnualAmount !== undefined) parts.push(formatEur(right.maxAnnualAmount, 0));
  return parts.length > 0
    ? `Sondertilgungsrecht laut Vertrag: bis ${parts.join(' bzw. ')} pro Jahr.`
    : 'Sondertilgungsrecht ohne hinterlegte Obergrenze.';
});

const chart = $derived.by(() => {
  if (!result) return { labels: [] as string[], series: [] };
  // Das angebrochene Stichtagsjahr würde als Knick nach unten erscheinen
  const firstYear = stichtag.slice(5) === '01-01' ? stichtagYear : stichtagYear + 1;
  const years = new Set<number>();
  for (const r of result.rates) {
    for (const [y, v] of r.base.yearlyInterest) if (v > 0) years.add(y);
    for (const [y, v] of r.changed.yearlyInterest) if (v > 0) years.add(y);
  }
  const sorted = [...years].filter((y) => y >= firstYear).sort((a, b) => a - b);
  const pick = (m: Map<number, number>) => sorted.map((y) => Math.round(m.get(y) ?? 0));
  const [low, mid, high] = result.rates;
  const series = [];
  if (low) {
    series.push({
      name: `Günstig ${formatPercent(low.followUpRate)}`,
      color: 'var(--color-szenario)',
      values: pick(low.base.yearlyInterest),
      dashed: true,
    });
  }
  if (mid) {
    series.push({
      name: `Mittel ${formatPercent(mid.followUpRate)}`,
      color: 'var(--color-zinsen)',
      values: pick(mid.base.yearlyInterest),
    });
  }
  if (high) {
    series.push({
      name: `Ungünstig ${formatPercent(high.followUpRate)}`,
      color: 'var(--color-danger)',
      values: pick(high.base.yearlyInterest),
      dashed: true,
    });
  }
  if (mid && hasChanges) {
    series.push({
      name: `Mit Änderungen, mittel ${formatPercent(mid.followUpRate)}`,
      color: 'var(--color-tilgung)',
      values: pick(mid.changed.yearlyInterest),
    });
  }
  return { labels: sorted.map(String), series };
});

function deltaText(value: number): string {
  if (Math.abs(value) < 0.5) return '±0 €';
  return value < 0 ? `${formatEur(-value, 0)} weniger` : `${formatEur(value, 0)} mehr`;
}

function deltaColor(value: number): string {
  if (Math.abs(value) < 0.5) return 'var(--color-muted)';
  return value < 0 ? 'var(--color-tilgung)' : 'var(--color-zinsen)';
}

function monthsText(months: number | null): string {
  if (months === null || months === 0) return '';
  const abs = Math.abs(months);
  const unit = abs === 1 ? 'Monat' : 'Monate';
  return months > 0 ? `${abs} ${unit} früher` : `${abs} ${unit} später`;
}

function payoffText(date: string | null): string {
  return date ? formatMonthYearDe(date) : 'nicht im Rechenzeitraum';
}

function describeChanges(c: WhatIfChanges): string {
  const parts: string[] = [];
  if (c.oneTime)
    parts.push(
      `Sondertilgung ${formatEur(c.oneTime.amount, 0)} am ${formatDateDe(c.oneTime.date)}`
    );
  if (c.annual)
    parts.push(
      `jährlich ${formatEur(c.annual.amount, 0)} (${c.annual.fromYear}–${c.annual.toYear})`
    );
  if (c.paymentChange) {
    parts.push(
      c.paymentChange.monthlyPayment > 0
        ? `Rate ${formatEur(c.paymentChange.monthlyPayment, 0)} für ${c.paymentChange.months} Monate ab ${formatDateDe(c.paymentChange.from)}`
        : `Rate ${c.paymentChange.months} Monate ausgesetzt ab ${formatDateDe(c.paymentChange.from)}`
    );
  }
  return parts.join(', ');
}

function resetChanges() {
  oneTimeAmount = 0;
  annualAmount = 0;
  pauseEnabled = false;
  savedNotice = '';
}

function saveAsScenario() {
  const mid = result?.rates[1];
  if (!activeLoan || !mid) return;
  const scenario = buildWhatIfScenario({
    loan: activeLoan,
    start: stichtag,
    followUpRate: mid.followUpRate,
    changes,
    id: `sc-wi-${Date.now()}`,
    name: `${activeLoan.name}: ${hasChanges ? 'Was wäre wenn' : 'Anschluss'} (${formatPercent(mid.followUpRate)})`,
    description: hasChanges
      ? `${describeChanges(changes)}; Anschlusszins ${formatPercent(mid.followUpRate)}.`
      : `Anschlusszins ${formatPercent(mid.followUpRate)}.`,
    createdAt: new Date().toISOString(),
  });
  onUpdateProject({ ...project, scenarios: [...project.scenarios, scenario] });
  savedNotice = `Als Szenario „${scenario.name}“ gespeichert.`;
}
</script>

<section class="space-y-5" aria-labelledby="whatif-heading">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div class="max-w-2xl">
      <h1 id="whatif-heading" class="text-2xl font-bold tracking-tight">Was wäre wenn</h1>
      <p class="text-sm mt-1" style="color: var(--color-muted);">
        Sondertilgungen oder eine Ratenpause ausprobieren und sehen, wie sich die Zinslast bei
        verschiedenen Anschlusszinsen verändert. Die Darlehensdaten bleiben dabei unverändert;
        gerechnet wird ab dem Stichtag {formatDateDe(stichtag)}.
      </p>
    </div>
    {#if eligibleLoans.length > 1}
      <div>
        <label for="wi-loan" class="block text-xs font-semibold mb-1">Darlehen</label>
        <select id="wi-loan" class="fs-input" value={activeLoan?.id} onchange={(e) => (selectedLoanId = e.currentTarget.value)}>
          {#each eligibleLoans as loan}
            <option value={loan.id}>{loan.name}</option>
          {/each}
        </select>
      </div>
    {/if}
  </div>

  {#if !activeLoan || !result}
    <div class="fs-card p-5 text-sm" style="color: var(--color-muted);">
      Zum Stichtag läuft kein Darlehen mehr, für das sich etwas durchrechnen ließe.
    </div>
  {:else}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <!-- Eingaben -->
      <div class="lg:col-span-5 fs-card p-5 space-y-5">
        <fieldset class="space-y-2">
          <legend class="text-base font-semibold">Anschlusszins</legend>
          <p class="text-xs" style="color: var(--color-muted);">
            {#if result.followUpRateApplies}
              Gilt ab {result.fixedRateEndDate ? `Ende der Zinsbindung (${formatDateDe(result.fixedRateEndDate)})` : 'dem angenommenen Anschluss'} und ersetzt dort angenommene Zinssätze.
            {:else}
              Für dieses Darlehen ist kein künftiges Zinsbindungsende hinterlegt; der Anschlusszins wirkt sich nicht aus.
            {/if}
          </p>
          <div class="grid grid-cols-3 gap-2">
            {#each RATE_LABELS as label, i}
              <div>
                <label for="wi-rate-{i}" class="block text-xs font-semibold mb-1">{label} (%)</label>
                <input id="wi-rate-{i}" type="number" step="0.05" min="0" max="15" class="fs-input" bind:value={ratePcts[i]} />
              </div>
            {/each}
          </div>
        </fieldset>

        <fieldset class="space-y-2 pt-4" style="border-top: 1px solid var(--color-line);">
          <legend class="text-base font-semibold">Einmalige Sondertilgung</legend>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="wi-once-amount" class="block text-xs font-semibold mb-1">Betrag (€)</label>
              <input id="wi-once-amount" type="number" step="500" min="0" class="fs-input" bind:value={oneTimeAmount} />
            </div>
            <div>
              <label for="wi-once-date" class="block text-xs font-semibold mb-1">Datum</label>
              <input id="wi-once-date" type="date" class="fs-input" bind:value={oneTimeDate} />
            </div>
          </div>
        </fieldset>

        <fieldset class="space-y-2 pt-4" style="border-top: 1px solid var(--color-line);">
          <legend class="text-base font-semibold">Jährliche Sondertilgung</legend>
          <div class="grid grid-cols-3 gap-2">
            <div>
              <label for="wi-annual-amount" class="block text-xs font-semibold mb-1">Betrag (€)</label>
              <input id="wi-annual-amount" type="number" step="500" min="0" class="fs-input" bind:value={annualAmount} />
            </div>
            <div>
              <label for="wi-annual-from" class="block text-xs font-semibold mb-1">Ab Jahr</label>
              <input id="wi-annual-from" type="number" step="1" min={stichtagYear} max="2100" class="fs-input" bind:value={annualFrom} />
            </div>
            <div>
              <label for="wi-annual-to" class="block text-xs font-semibold mb-1">Bis Jahr</label>
              <input id="wi-annual-to" type="number" step="1" min={annualFrom} max="2100" class="fs-input" bind:value={annualTo} />
            </div>
          </div>
          <p class="text-xs" style="color: var(--color-muted);">Jeweils zum 31.12. {rightText}</p>
        </fieldset>

        <fieldset class="space-y-2 pt-4" style="border-top: 1px solid var(--color-line);">
          <legend class="text-base font-semibold">Rate vorübergehend ändern</legend>
          <label class="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" bind:checked={pauseEnabled} class="accent-[#087e70]" />
            Rate für einige Monate senken, aussetzen oder erhöhen
          </label>
          {#if pauseEnabled}
            <div class="grid grid-cols-3 gap-2">
              <div>
                <label for="wi-pause-from" class="block text-xs font-semibold mb-1">Ab</label>
                <input id="wi-pause-from" type="date" class="fs-input" bind:value={pauseFrom} />
              </div>
              <div>
                <label for="wi-pause-months" class="block text-xs font-semibold mb-1">Monate</label>
                <input id="wi-pause-months" type="number" step="1" min="1" max="120" class="fs-input" bind:value={pauseMonths} />
              </div>
              <div>
                <label for="wi-pause-payment" class="block text-xs font-semibold mb-1">Rate (€)</label>
                <input id="wi-pause-payment" type="number" step="50" min="0" class="fs-input" bind:value={pausePayment} />
              </div>
            </div>
            <p class="text-xs" style="color: var(--color-muted);">
              0 € = Rate aussetzen. Danach gilt wieder die vorherige Rate.
              {#if result.interestAtPaymentChange !== null}
                Allein die Zinsen betragen zu Beginn etwa {formatEur(result.interestAtPaymentChange, 0)} im Monat.
              {/if}
            </p>
          {/if}
        </fieldset>

        <div class="flex flex-wrap gap-2 pt-1">
          <button type="button" class="fs-btn-primary" onclick={saveAsScenario}>Als Szenario speichern</button>
          <button type="button" class="fs-btn-secondary" onclick={resetChanges} disabled={!hasChanges}>Zurücksetzen</button>
        </div>
        <p class="text-xs" style="color: var(--color-muted);">
          Das Szenario rechnet mit dem mittleren Anschlusszins und erscheint unter „Szenarien“.
        </p>
        {#if savedNotice}
          <p class="text-xs font-medium" style="color: var(--color-tilgung);" role="status">{savedNotice}</p>
        {/if}
      </div>

      <!-- Ergebnisse -->
      <div class="lg:col-span-7 space-y-4">
        {#if result.rightIssues.length > 0 || result.paymentChangeBelowInterest}
          <div
            class="p-4 rounded-lg text-sm space-y-1.5"
            style="background-color: var(--color-szenario-soft); border: 1px solid var(--color-line);"
          >
            {#each result.rightIssues as issue}
              <p>
                {#if issue.limit === null}
                  {issue.year}: Sondertilgung von {formatEur(issue.amount, 0)} vor Ende der Zinsbindung, ohne hinterlegtes Sondertilgungsrecht. Banken verlangen dafür meist eine Vorfälligkeitsentschädigung, die hier nicht eingerechnet ist.
                {:else}
                  {issue.year}: Sondertilgungen von {formatEur(issue.amount, 0)} liegen über dem vertraglichen Rahmen von {formatEur(issue.limit, 0)}. Gerechnet wird trotzdem mit dem vollen Betrag.
                {/if}
              </p>
            {/each}
            {#if result.paymentChangeBelowInterest}
              <p>
                Die geänderte Rate deckt die Zinsen nicht. Gerechnet wird so, als würden die Zinsen weiter gezahlt
                (Tilgungsaussetzung). Bei einer Stundung kämen die Zinsen zur Restschuld hinzu.
              </p>
            {/if}
          </div>
        {/if}

        {#if result.untilFixedEnd && result.fixedRateEndDate}
          {@const u = result.untilFixedEnd}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div class="fs-card p-4">
              <div class="text-xs font-medium" style="color: var(--color-muted);">
                Zinsen bis Zinsbindungsende {formatDateDe(result.fixedRateEndDate)}
              </div>
              <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-zinsen);">
                {formatEur(u.interestChanged, 0)}
              </div>
              <div class="text-xs mt-1 tabular-nums" style="color: var(--color-muted);">
                ohne Änderungen {formatEur(u.interestBase, 0)} ·
                <span style="color: {deltaColor(u.interestChanged - u.interestBase)};">{deltaText(u.interestChanged - u.interestBase)}</span>
              </div>
            </div>
            <div class="fs-card p-4">
              <div class="text-xs font-medium" style="color: var(--color-muted);">
                Restschuld zum Anschluss
              </div>
              <div class="text-2xl font-bold tabular-nums mt-1">
                {formatEur(u.balanceChanged, 0)}
              </div>
              <div class="text-xs mt-1 tabular-nums" style="color: var(--color-muted);">
                ohne Änderungen {formatEur(u.balanceBase, 0)} ·
                <span style="color: {deltaColor(u.balanceChanged - u.balanceBase)};">{deltaText(u.balanceChanged - u.balanceBase)}</span>
              </div>
            </div>
          </div>
        {/if}

        <div class="fs-card p-5">
          <h2 class="text-base font-semibold">Zinsen ab Stichtag je Anschlusszins</h2>
          <p class="text-xs mt-0.5 mb-3" style="color: var(--color-muted);">
            {#if hasChanges}
              Mit den Änderungen links{result.extraSpecialRepayment > 0 ? `, davon ${formatEur(result.extraSpecialRepayment, 0)} Sondertilgung` : ''}.
            {:else}
              Noch keine Änderung eingetragen; die Tabelle zeigt die Zinslast ohne Änderungen.
            {/if}
          </p>
          <div class="overflow-x-auto">
            <table class="w-full text-sm tabular-nums border-collapse">
              <thead>
                <tr class="text-xs text-left" style="color: var(--color-muted); border-bottom: 1px solid var(--color-line);">
                  <th scope="col" class="py-2 pr-3 font-semibold">Anschlusszins</th>
                  <th scope="col" class="py-2 px-2 text-right font-semibold">Ohne Änderungen</th>
                  {#if hasChanges}
                    <th scope="col" class="py-2 px-2 text-right font-semibold">Mit Änderungen</th>
                    <th scope="col" class="py-2 px-2 text-right font-semibold">Differenz</th>
                  {/if}
                  <th scope="col" class="py-2 pl-2 text-right font-semibold">Abbezahlt</th>
                </tr>
              </thead>
              <tbody>
                {#each result.rates as r, i}
                  <tr style="border-bottom: 1px solid var(--color-line);">
                    <th scope="row" class="py-2 pr-3 text-left font-medium">
                      {RATE_LABELS[i]} <span style="color: var(--color-muted);">{formatPercent(r.followUpRate)}</span>
                    </th>
                    <td class="py-2 px-2 text-right">{formatEur(r.base.interest, 0)}</td>
                    {#if hasChanges}
                      <td class="py-2 px-2 text-right">{formatEur(r.changed.interest, 0)}</td>
                      <td class="py-2 px-2 text-right font-semibold" style="color: {deltaColor(r.interestDelta)};">{deltaText(r.interestDelta)}</td>
                    {/if}
                    <td class="py-2 pl-2 text-right">
                      {#if hasChanges && r.changed.payoffDate !== r.base.payoffDate}
                        {payoffText(r.changed.payoffDate)}
                        <span class="block text-xs" style="color: var(--color-muted);">
                          statt {payoffText(r.base.payoffDate)}{monthsText(r.monthsEarlier) ? ` · ${monthsText(r.monthsEarlier)}` : ''}
                        </span>
                      {:else}
                        {payoffText(r.base.payoffDate)}
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if result.rates.some((r) => !r.base.payoffDate || !r.changed.payoffDate)}
            <p class="text-xs mt-2" style="color: var(--color-muted);">
              „Nicht im Rechenzeitraum“: Mit dieser Rate ist das Darlehen innerhalb von {Math.round(settings.maxHorizonMonths / 12)} Jahren ab Tilgungsbeginn nicht abbezahlt; die Zinsen zählen nur bis dahin.
            </p>
          {/if}
        </div>

        <LineChart
          title="Zinsen pro Jahr"
          subtitle={result.fixedRateEndDate ? `Bis ${formatDateDe(result.fixedRateEndDate)} fest, danach je nach Anschlusszins` : ''}
          labels={chart.labels}
          series={chart.series}
          highlightLabel={result.fixedRateEndDate?.slice(0, 4) ?? ''}
        />

        <p class="text-xs" style="color: var(--color-muted);">
          Ob Geld besser in die Sondertilgung oder als Rücklage bzw. Anlage gehen sollte, hängt von der eigenen Lage ab.
          Einen Vergleich nach Steuern gibt es unter
          <button type="button" class="underline cursor-pointer" style="color: var(--color-tilgung);" onclick={() => onNavigate('goals')}>Zielplanung</button>
          im Reiter Liquidität.
        </p>
      </div>
    </div>
  {/if}
</section>
