<script lang="ts">
import { CHART_TOKENS, yearlyPoints } from '../../lib/credit/display.ts';
import { formatDateDe, formatEur, formatPercent } from '../../lib/credit/format.ts';
import {
  EVENT_TYPE_LABELS,
  type FinancingProject,
  type ProjectScheduleResult,
  type StichtagSnapshot,
} from '../../lib/credit/types.ts';
import LineChart from '../ui/LineChart.svelte';

let {
  project,
  schedule,
  snapshot,
  stichtag,
  onStichtagChange,
  onNavigate,
}: {
  project: FinancingProject;
  schedule: ProjectScheduleResult;
  snapshot: StichtagSnapshot;
  stichtag: string;
  onStichtagChange: (iso: string) => void;
  onNavigate: (tab: string) => void;
} = $props();

const minYear = $derived.by(() => {
  const first = schedule.timeline[0]?.date;
  return first ? Number(first.slice(0, 4)) : 2018;
});

const maxYear = $derived.by(() => {
  const last = schedule.timeline[schedule.timeline.length - 1]?.date;
  return last ? Math.max(Number(last.slice(0, 4)), 2045) : 2056;
});

const totalSliderMonths = $derived(Math.max(12, (maxYear - minYear) * 12 + 11));

const currentSliderMonth = $derived.by(() => {
  const y = Number(stichtag.slice(0, 4));
  const m = Number(stichtag.slice(5, 7));
  const val = (y - minYear) * 12 + (m - 1);
  return Math.min(totalSliderMonths, Math.max(0, val));
});

function handleSliderInput(e: Event) {
  const val = Number((e.currentTarget as HTMLInputElement).value);
  const year = minYear + Math.floor(val / 12);
  const month = (val % 12) + 1;
  const lastDay = new Date(year, month, 0).getDate();
  onStichtagChange(`${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
}

const balanceChartData = $derived.by(() => {
  const pts = yearlyPoints(schedule.timeline);
  const labels = pts.map((p) => p.date.slice(0, 4));
  const series = [
    {
      name: 'Gesamtverschuldung',
      color: CHART_TOKENS.tilgung,
      values: pts.map((p) => Math.round(p.totalBalance)),
    },
  ];
  const palette = [CHART_TOKENS.szenario, CHART_TOKENS.zinsen, '#6b7280'];
  const activeLoans = project.loans.filter((l) =>
    pts.some((p) => (p.loanBalances[l.id] ?? 0) > 100)
  );
  activeLoans.forEach((loan, idx) => {
    series.push({
      name: loan.name,
      color: palette[idx % palette.length] ?? CHART_TOKENS.szenario,
      values: pts.map((p) => Math.round(p.loanBalances[loan.id] ?? 0)),
      dashed: idx > 0,
    });
  });
  return { labels, series };
});

const cumulativeChartData = $derived.by(() => {
  const pts = yearlyPoints(schedule.timeline);
  return {
    labels: pts.map((p) => p.date.slice(0, 4)),
    series: [
      {
        name: 'Kumulierte Tilgung',
        color: CHART_TOKENS.tilgung,
        values: pts.map((p) => Math.round(p.cumulativeRepayment)),
      },
      {
        name: 'Kumulierte Zinsen',
        color: CHART_TOKENS.zinsen,
        values: pts.map((p) => Math.round(p.cumulativeInterest)),
      },
    ],
  };
});

const upcomingFixedEnds = $derived.by(() => {
  return project.loans
    .filter((l) => l.fixedRateEndDate && l.status !== 'paid_off')
    .map((l) => {
      const res = schedule.loanResults[l.id];
      const end = l.fixedRateEndDate ?? '';
      const untilEnd = res?.periods.filter((p) => p.date <= end) ?? [];
      const balanceAtEnd =
        untilEnd.length > 0 ? (untilEnd[untilEnd.length - 1]?.closingBalance ?? 0) : l.principal;
      return {
        loanId: l.id,
        loanName: l.name,
        date: end,
        balanceAtEnd,
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1));
});

const activeCount = $derived(snapshot.activeLoans.filter((l) => l.balance > 0.01).length);

const timelineMarkers = $derived.by(() => {
  const totalSpan = Math.max(1, maxYear - minYear);
  const seen = new Set<string>();
  return schedule.allEvents
    .filter((ev) => {
      const key = `${ev.date.slice(0, 7)}-${ev.type}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8)
    .map((ev) => {
      const y = Number(ev.date.slice(0, 4)) + (Number(ev.date.slice(5, 7)) - 1) / 12;
      const pct = Math.min(98, Math.max(2, ((y - minYear) / totalSpan) * 100));
      return { ...ev, pct };
    });
});
</script>

<section class="space-y-5" aria-labelledby="overview-heading">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 id="overview-heading" class="text-2xl font-bold tracking-tight">Finanzierungsübersicht</h1>
      <p class="text-sm mt-0.5" style="color: var(--color-muted);">
        Stichtag: <strong class="tabular-nums">{formatDateDe(stichtag)}</strong> · Historie geschätzt/bestätigt, Zukunft simuliert
      </p>
    </div>
    <div class="flex items-center gap-2 text-xs">
      <span class="fs-badge fs-badge-confirmed">Ø Sollzins: {formatPercent(snapshot.weightedNominalRate)}</span>
      {#if snapshot.payoffDate}
        <span class="fs-badge fs-badge-planned">
          Entschuldung: {formatDateDe(snapshot.payoffDate)}
        </span>
      {/if}
    </div>
  </div>

  <!-- Primary 4 KPI cards -->
  <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
    <div class="fs-card p-4">
      <div class="text-xs font-medium" style="color: var(--color-muted);">Restschuld</div>
      <div class="text-2xl font-bold tabular-nums mt-1">{formatEur(snapshot.remainingBalance, 0)}</div>
      <div class="text-xs mt-1" style="color: var(--color-muted);">
        von {formatEur(snapshot.totalOriginalPrincipal, 0)} ursprünglich
      </div>
    </div>

    <div class="fs-card p-4">
      <div class="text-xs font-medium" style="color: var(--color-muted);">Getilgt</div>
      <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-tilgung);">
        {formatEur(snapshot.repaidCapital, 0)}
      </div>
      <div class="text-xs mt-1" style="color: var(--color-muted);">
        inkl. abgeschlossener Darlehen
      </div>
    </div>

    <div class="fs-card p-4">
      <div class="text-xs font-medium" style="color: var(--color-muted);">Monatsrate</div>
      <div class="text-2xl font-bold tabular-nums mt-1">{formatEur(snapshot.monthlyPayment, 2)}</div>
      <div class="text-xs mt-1" style="color: var(--color-muted);">
        {activeCount} aktive Darlehen · Tilgung {formatEur(snapshot.monthlyRepayment, 0)}
      </div>
    </div>

    <div class="fs-card p-4">
      <div class="text-xs font-medium" style="color: var(--color-muted);">Zinsen / Monat</div>
      <div class="text-2xl font-bold tabular-nums mt-1" style="color: var(--color-zinsen);">
        {formatEur(snapshot.monthlyInterest, 0)}
      </div>
      <div class="text-xs mt-1" style="color: var(--color-muted);">
        Bisher gezahlt: {formatEur(snapshot.paidInterestToDate, 0)}
      </div>
    </div>
  </div>

  <!-- Main chart + Next Decisions panel -->
  <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
    <div class="lg:col-span-8">
      <LineChart
        title="Restschuld im Zeitverlauf"
        headingLevel={2}
        subtitle="Gesamtverschuldung und Einzeldarlehen · vertikale Linie markiert Stichtag"
        labels={balanceChartData.labels}
        series={balanceChartData.series}
        highlightLabel={stichtag.slice(0, 4)}
      />
    </div>

    <div class="lg:col-span-4 fs-card p-5 flex flex-col justify-between gap-4">
      <div>
        <h2 class="text-base font-semibold tracking-tight mb-3">Nächste Entscheidungen</h2>
        <div class="space-y-4">
          {#each upcomingFixedEnds as item}
            <div class="pb-3" style="border-bottom: 1px solid var(--color-line);">
              <div class="text-xs tabular-nums" style="color: var(--color-muted);">
                {formatDateDe(item.date)}
              </div>
              <div class="text-xl font-bold tabular-nums mt-0.5">
                {formatEur(item.balanceAtEnd, 0)}
              </div>
              <div class="text-xs mt-0.5" style="color: var(--color-muted);">
                {item.loanName} — Zinsbindung endet
              </div>
            </div>
          {/each}

          <div>
            <div class="text-xs" style="color: var(--color-muted);">Verfügbare Liquidität</div>
            <div class="text-lg font-semibold tabular-nums mt-0.5">
              {formatEur(project.liquidity.availableLiquidity, 0)}
            </div>
            <div class="text-xs" style="color: var(--color-muted);">
              Mindestreserve: {formatEur(project.liquidity.minimumReserve, 0)} · Zukünftige Zinsen: {formatEur(snapshot.futureInterest, 0)}
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        class="fs-btn-primary w-full"
        onclick={() => onNavigate('refinancing')}
      >
        Anschluss simulieren
      </button>
    </div>
  </div>

  <!-- Global Stichtag & Timeline Slider -->
  <div class="fs-card p-5">
    <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
      <div>
        <h2 class="text-sm font-semibold">Zeitachse / globaler Stichtag</h2>
        <p class="text-xs" style="color: var(--color-muted);">
          Verschiebe den Stichtag, um Restschuld, Zinsanteil, aktive Darlehen und Ereignisse zu jedem Zeitpunkt zu prüfen.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <label for="stichtag-date-input" class="text-xs font-medium" style="color: var(--color-muted);">
          Datum:
        </label>
        <input
          id="stichtag-date-input"
          type="date"
          class="fs-input !w-auto text-xs"
          value={stichtag}
          oninput={(e) => onStichtagChange((e.currentTarget as HTMLInputElement).value)}
        />
      </div>
    </div>

    <div class="pt-2 space-y-3">
      <input
        type="range"
        aria-label="Globaler Stichtag auf der Zeitachse"
        min="0"
        max={totalSliderMonths}
        value={currentSliderMonth}
        oninput={handleSliderInput}
        class="w-full accent-[#087e70] cursor-pointer"
      />
      <div class="flex items-center justify-between text-xs tabular-nums" style="color: var(--color-muted);">
        <span>{minYear}</span>
        <span>Aktuell gewählt: <strong style="color: var(--color-ink);">{formatDateDe(stichtag)}</strong></span>
        <span>{maxYear}</span>
      </div>
      {#if timelineMarkers.length > 0}
        <div class="flex flex-wrap items-center gap-2 pt-1">
          <span class="text-xs font-medium" style="color: var(--color-muted);">Meilensteine:</span>
          {#each timelineMarkers as marker}
            <button
              type="button"
              class="min-h-7 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer tabular-nums"
              style="border-color: var(--color-line); background-color: var(--color-card-subtle); color: var(--color-ink);"
              title="{formatDateDe(marker.date)}: {marker.label || EVENT_TYPE_LABELS[marker.type]}"
              onclick={() => onStichtagChange(marker.date)}
            >
              {formatDateDe(marker.date)} · {marker.label || EVENT_TYPE_LABELS[marker.type]}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>

  <!-- Cumulative Costs Chart -->
  <LineChart
    title="Kumulierte Finanzierungskosten"
    headingLevel={2}
    subtitle="Getilgtes Kapital im Verhältnis zu gezahlten und simulierten Zinsen"
    labels={cumulativeChartData.labels}
    series={cumulativeChartData.series}
    height={210}
    highlightLabel={stichtag.slice(0, 4)}
  />
</section>
