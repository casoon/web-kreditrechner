<script lang="ts">
import {
  compareAcquisition,
  createDefaultAcquisition,
  defaultOpportunityRate,
} from '../../lib/credit/acquisition.ts';
import { CHART_TOKENS } from '../../lib/credit/display.ts';
import { formatEur, formatPercent } from '../../lib/credit/format.ts';
import {
  ACQUISITION_VARIANT_LABELS,
  type AcquisitionComparison,
  AcquisitionComparisonSchema,
  type AcquisitionVariantKind,
  type EngineSettings,
  type FinancingProject,
} from '../../lib/credit/types.ts';
import LineChart from '../ui/LineChart.svelte';

let {
  project,
  settings,
  onUpdateProject,
}: {
  project: FinancingProject;
  settings: EngineSettings;
  onUpdateProject: (next: FinancingProject) => void;
} = $props();

const KINDS: AcquisitionVariantKind[] = ['cash', 'financed', 'lease'];
const VARIANT_COLORS: Record<AcquisitionVariantKind, string> = {
  cash: CHART_TOKENS.tilgung,
  financed: CHART_TOKENS.szenario,
  lease: CHART_TOKENS.zinsen,
};

function initialDraft(): AcquisitionComparison {
  const stored = $state.snapshot(project.acquisition);
  return stored ?? createDefaultAcquisition(project);
}

let draft = $state<AcquisitionComparison>(initialDraft());
let loadedFor = $state(project.id);
let savedMsg = $state('');

$effect(() => {
  if (project.id !== loadedFor) {
    draft = initialDraft();
    loadedFor = project.id;
    savedMsg = '';
  }
});

/** Prozentwerte im Formular, Dezimalwerte im Modell */
function toPct(x: number): number {
  return Math.round(x * 10000) / 100;
}
function fromPct(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n / 100 : 0;
}
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

const parsed = $derived(AcquisitionComparisonSchema.safeParse($state.snapshot(draft)));
const result = $derived(
  parsed.success ? compareAcquisition(parsed.data, project.liquidity, settings.roundingMode) : null
);
const isBusiness = $derived(draft.tax.mode === 'business');
const isDirty = $derived(
  JSON.stringify($state.snapshot(draft)) !== JSON.stringify(project.acquisition ?? null)
);
const fallbackRate = $derived(defaultOpportunityRate(project.liquidity));

const chart = $derived.by(() => {
  if (!result) return { labels: [] as string[], series: [] };
  const H = result.horizonMonths;
  const months: number[] = [];
  for (let m = 0; m < H; m += 12) months.push(m);
  months.push(H);
  return {
    labels: months.map((m) => (m === 0 ? 'Start' : `${(m / 12).toLocaleString('de-DE')} J.`)),
    series: result.variants.map((v) => ({
      name: v.label,
      color: VARIANT_COLORS[v.kind],
      values: months.map((m) => Math.round(v.timeline[m] ?? 0)),
    })),
  };
});

type Row = {
  label: string;
  value: (v: NonNullable<typeof result>['variants'][number]) => number;
  sign?: '+' | '−';
  info?: boolean;
  total?: boolean;
  businessOnly?: boolean;
};

const ROWS: Row[] = [
  { label: 'Zahlungen bei Übernahme', value: (v) => v.upfront, sign: '+' },
  { label: 'Laufende Raten', value: (v) => v.regularPayments, sign: '+' },
  { label: 'davon Zinsen', value: (v) => v.interest, info: true },
  { label: 'Schlussrate, Kaufoption, Rückgabe', value: (v) => v.endPayments, sign: '+' },
  { label: 'Sonstige Kosten', value: (v) => v.runningCosts, sign: '+' },
  { label: 'Vorsteuer (netto)', value: (v) => v.vatNet, sign: '−', businessOnly: true },
  { label: 'Ertragsteuer-Effekt', value: (v) => v.incomeTaxNet, sign: '−', businessOnly: true },
  { label: 'Restschuld am Ende', value: (v) => v.remainingDebt, sign: '+' },
  { label: 'Fahrzeugwert am Ende', value: (v) => v.endAssetValue, sign: '−' },
  { label: 'Kosten ohne Zinseffekt', value: (v) => v.nominalNetCost, total: true },
  { label: 'Zinseffekt (Kapitalbindung)', value: (v) => v.opportunityCost, sign: '+' },
  { label: 'Gesamtkosten', value: (v) => v.totalCost, total: true },
];

function addValuePoint() {
  const last = draft.valueModel.points[draft.valueModel.points.length - 1];
  const month = last ? last.month + 12 : 12;
  const valuePct = last ? Math.max(0, Math.round((last.valuePct - 0.1) * 100) / 100) : 0.76;
  draft.valueModel.points.push({ month, valuePct });
}

function addCostItem() {
  draft.costs.push({
    id: `cost-${Date.now()}`,
    label: 'Neuer Kostenposten',
    amount: 0,
    interval: 'monthly',
    month: 0,
    indexed: true,
    vatApplicable: true,
    appliesTo: ['cash', 'financed', 'lease'],
  });
}

function toggleApplies(index: number, kind: AcquisitionVariantKind, on: boolean) {
  const item = draft.costs[index];
  if (!item) return;
  item.appliesTo = on
    ? [...new Set([...item.appliesTo, kind])]
    : item.appliesTo.filter((k) => k !== kind);
}

function save(e: Event) {
  e.preventDefault();
  if (!parsed.success) return;
  onUpdateProject({ ...project, acquisition: parsed.data });
  savedMsg = 'Vergleich im Projekt gespeichert.';
}

function resetToDefaults() {
  draft = createDefaultAcquisition(project);
  savedMsg = '';
}
</script>

<section class="space-y-5" aria-labelledby="acq-heading">
  <div>
    <h1 id="acq-heading" class="text-2xl font-bold tracking-tight">Kauf oder Leasing</h1>
    <p class="text-sm mt-0.5" style="color: var(--color-muted);">
      Barkauf, Finanzierung und Leasing über denselben Zeitraum vergleichen – mit Wertverlust,
      sonstigen Kosten, Kapitalbindung und optional gewerblicher Steuer. Der Vergleich ist ein
      Rechner und verändert die Darlehen des Projekts nicht.
    </p>
  </div>

  {#if result}
    <!-- KPI je Variante -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
      {#each result.variants as v (v.kind)}
        <div class="fs-card p-4" style="border-top: 4px solid {VARIANT_COLORS[v.kind]};">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">{v.label}</h2>
            {#if result.cheapest === v.kind && result.variants.length > 1}
              <span class="fs-badge fs-badge-confirmed">Günstigste Variante</span>
            {/if}
          </div>
          <div class="text-2xl font-bold tabular-nums mt-1">{formatEur(v.totalCost, 0)}</div>
          <div class="text-xs mt-0.5" style="color: var(--color-muted);">
            Gesamtkosten nach {result.horizonMonths} Monaten inkl. Zinseffekt
          </div>
          <dl class="grid grid-cols-2 gap-x-3 gap-y-1 text-xs mt-3 tabular-nums">
            <dt style="color: var(--color-muted);">Je Monat</dt>
            <dd class="text-right font-semibold">{formatEur(v.monthlyEquivalent, 0)}</dd>
            <dt style="color: var(--color-muted);">Je Kilometer</dt>
            <dd class="text-right font-semibold">{formatEur(v.costPerKm, 2)}</dd>
            <dt style="color: var(--color-muted);">Ø laufende Belastung</dt>
            <dd class="text-right font-semibold">{formatEur(v.recurringMonthly, 0)}</dd>
            <dt style="color: var(--color-muted);">Bei Übernahme</dt>
            <dd class="text-right font-semibold">{formatEur(v.upfront, 0)}</dd>
          </dl>
        </div>
      {/each}
    </div>

    {#if result.warnings.length > 0}
      <div class="fs-card p-4 text-xs space-y-1" style="background-color: var(--color-zinsen-soft);" role="status">
        {#each result.warnings as w}
          <p>{w}</p>
        {/each}
      </div>
    {/if}
  {:else}
    <div class="fs-card p-4 text-sm" style="background-color: var(--color-danger-soft); color: var(--color-danger);" role="alert">
      Die Eingaben sind unvollständig oder ungültig. Bitte alle Pflichtfelder mit Zahlen füllen.
    </div>
  {/if}

  <form class="space-y-4" onsubmit={save}>
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <!-- Fahrzeug & Zeitraum -->
      <fieldset class="fs-card p-5 space-y-3">
        <legend class="text-base font-semibold px-1">Fahrzeug & Zeitraum</legend>
        <div>
          <label for="acq-name" class="block text-xs font-semibold mb-1">Bezeichnung</label>
          <input id="acq-name" type="text" class="fs-input" bind:value={draft.assetName} />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="acq-list" class="block text-xs font-semibold mb-1">Listenpreis brutto (€)</label>
            <input id="acq-list" type="number" step="100" min="0" class="fs-input" bind:value={draft.listPrice} />
          </div>
          <div>
            <label for="acq-price" class="block text-xs font-semibold mb-1">Kaufpreis brutto (€)</label>
            <input id="acq-price" type="number" step="100" min="0" class="fs-input" bind:value={draft.purchasePrice} />
          </div>
          <div>
            <label for="acq-start" class="block text-xs font-semibold mb-1">Übernahme</label>
            <input id="acq-start" type="date" class="fs-input" bind:value={draft.startDate} />
          </div>
          <div>
            <label for="acq-horizon" class="block text-xs font-semibold mb-1">Laufzeit (Monate)</label>
            <input id="acq-horizon" type="number" min="6" max="120" class="fs-input" bind:value={draft.horizonMonths} />
          </div>
          <div>
            <label for="acq-km" class="block text-xs font-semibold mb-1">Fahrleistung (km/Jahr)</label>
            <input id="acq-km" type="number" step="1000" min="0" class="fs-input" bind:value={draft.annualKm} />
          </div>
          <div>
            <label for="acq-opp" class="block text-xs font-semibold mb-1">Kalkulationszins (%)</label>
            <input
              id="acq-opp"
              type="number"
              step="0.1"
              min="0"
              max="30"
              class="fs-input"
              placeholder={String(toPct(fallbackRate)).replace('.', ',')}
              aria-describedby="acq-opp-hint"
              bind:value={
                () => (draft.opportunityRate === undefined ? null : toPct(draft.opportunityRate)),
                (v) => (draft.opportunityRate = v === null || v === undefined || String(v) === '' ? undefined : fromPct(v))
              }
            />
          </div>
        </div>
        <p id="acq-opp-hint" class="text-xs" style="color: var(--color-muted);">
          Laufzeit gilt für Leasing und als Betrachtungszeitraum aller Varianten. Kalkulationszins leer =
          Guthabenzins nach Abgeltungssteuer aus dem Liquiditätsprofil ({formatPercent(fallbackRate)}).
        </p>
      </fieldset>

      <!-- Wertverlust -->
      <fieldset class="fs-card p-5 space-y-3">
        <legend class="text-base font-semibold px-1">Wertverlust</legend>
        <div class="flex gap-4 text-sm">
          <label class="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="acq-value-mode" value="simple" bind:group={draft.valueModel.mode} />
            Zwei Parameter
          </label>
          <label class="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="acq-value-mode" value="points" bind:group={draft.valueModel.mode} />
            Stützpunkte
          </label>
        </div>
        {#if draft.valueModel.mode === 'simple'}
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="acq-loss1" class="block text-xs font-semibold mb-1">1. Jahr (% vom Listenpreis)</label>
              <input
                id="acq-loss1"
                type="number"
                step="0.5"
                min="0"
                max="100"
                class="fs-input"
                bind:value={() => toPct(draft.valueModel.firstYearLossPct), (v) => (draft.valueModel.firstYearLossPct = fromPct(v))}
              />
            </div>
            <div>
              <label for="acq-lossn" class="block text-xs font-semibold mb-1">Folgejahre (% p. a.)</label>
              <input
                id="acq-lossn"
                type="number"
                step="0.5"
                min="0"
                max="100"
                class="fs-input"
                bind:value={() => toPct(draft.valueModel.annualLossPct), (v) => (draft.valueModel.annualLossPct = fromPct(v))}
              />
            </div>
          </div>
        {:else}
          <table class="w-full text-xs tabular-nums">
            <caption class="sr-only">Marktwert in Prozent vom Listenpreis nach Monaten</caption>
            <thead>
              <tr style="color: var(--color-muted);">
                <th scope="col" class="text-left py-1">Nach Monat</th>
                <th scope="col" class="text-left py-1">Wert (% Listenpreis)</th>
                <th scope="col"><span class="sr-only">Aktion</span></th>
              </tr>
            </thead>
            <tbody>
              {#each draft.valueModel.points as point, i}
                <tr>
                  <td class="py-1 pr-2">
                    <input
                      type="number"
                      min="1"
                      max="240"
                      class="fs-input"
                      aria-label="Stützpunkt {i + 1}: Monat"
                      bind:value={point.month}
                    />
                  </td>
                  <td class="py-1 pr-2">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="200"
                      class="fs-input"
                      aria-label="Stützpunkt {i + 1}: Wert in Prozent"
                      bind:value={() => toPct(point.valuePct), (v) => (point.valuePct = fromPct(v))}
                    />
                  </td>
                  <td class="py-1 text-right">
                    <button
                      type="button"
                      class="underline cursor-pointer"
                      style="color: var(--color-danger);"
                      aria-label="Stützpunkt {i + 1} entfernen"
                      onclick={() => draft.valueModel.points.splice(i, 1)}
                    >
                      Entfernen
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
          <button type="button" class="fs-btn-secondary" onclick={addValuePoint}>+ Stützpunkt</button>
        {/if}
        {#if result}
          <p class="text-xs" style="color: var(--color-muted);">
            Angesetzter Marktwert nach {result.horizonMonths} Monaten:
            <strong style="color: var(--color-ink);">{formatEur(result.marketValueAtEnd, 0)}</strong>
            ({formatPercent(draft.listPrice > 0 ? result.marketValueAtEnd / draft.listPrice : 0)} vom Listenpreis)
          </p>
        {/if}
      </fieldset>

      <!-- Steuer -->
      <fieldset class="fs-card p-5 space-y-3">
        <legend class="text-base font-semibold px-1">Steuer</legend>
        <div class="flex gap-4 text-sm">
          <label class="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="acq-tax-mode" value="private" bind:group={draft.tax.mode} />
            Privat
          </label>
          <label class="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="acq-tax-mode" value="business" bind:group={draft.tax.mode} />
            Gewerblich
          </label>
        </div>
        {#if isBusiness}
          <label class="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" bind:checked={draft.tax.vatDeductible} />
            Vorsteuerabzug berechtigt
          </label>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="acq-vat" class="block text-xs font-semibold mb-1">Umsatzsteuer (%)</label>
              <input
                id="acq-vat"
                type="number"
                step="1"
                min="0"
                max="50"
                class="fs-input"
                bind:value={() => toPct(draft.tax.vatRate), (v) => (draft.tax.vatRate = fromPct(v))}
              />
            </div>
            <div>
              <label for="acq-itax" class="block text-xs font-semibold mb-1">Grenzsteuersatz (%)</label>
              <input
                id="acq-itax"
                type="number"
                step="0.5"
                min="0"
                max="70"
                class="fs-input"
                bind:value={() => toPct(draft.tax.incomeTaxRate), (v) => (draft.tax.incomeTaxRate = fromPct(v))}
              />
            </div>
            <div>
              <label for="acq-afa" class="block text-xs font-semibold mb-1">AfA-Dauer (Monate)</label>
              <input id="acq-afa" type="number" min="1" max="240" class="fs-input" bind:value={draft.tax.depreciationMonths} />
            </div>
          </div>
          <label class="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" bind:checked={draft.tax.spreadLeaseDownPayment} />
            Leasingsonderzahlung über die Laufzeit verteilen
          </label>
          <p class="text-xs" style="color: var(--color-muted);">
            Die Besteuerung der Privatnutzung (1-%- bzw. 0,25-%-Regel oder Fahrtenbuch) hängt am
            Listenpreis und ist bei allen drei Varianten gleich. Sie fällt im Vergleich heraus.
          </p>
        {:else}
          <p class="text-xs" style="color: var(--color-muted);">
            Privat zählen alle Beträge brutto, ohne Steuerwirkung. Für Selbstständige und Firmen auf
            „Gewerblich“ umstellen: dann wirken Vorsteuer, AfA, Zinsen und Leasingraten als
            Betriebsausgaben.
          </p>
        {/if}
      </fieldset>
    </div>

    <!-- Varianten -->
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <fieldset class="fs-card p-5 space-y-3" style="border-top: 4px solid {VARIANT_COLORS.cash};">
        <legend class="text-base font-semibold px-1">{ACQUISITION_VARIANT_LABELS.cash}</legend>
        <label class="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" bind:checked={draft.cash.enabled} />
          Im Vergleich berücksichtigen
        </label>
        <p class="text-xs" style="color: var(--color-muted);">
          Kaufpreis wird bei Übernahme bezahlt. Das gebundene Kapital fehlt in der Anlage; das
          zeigt der Zinseffekt.
        </p>
      </fieldset>

      <fieldset class="fs-card p-5 space-y-3" style="border-top: 4px solid {VARIANT_COLORS.financed};">
        <legend class="text-base font-semibold px-1">{ACQUISITION_VARIANT_LABELS.financed}</legend>
        <label class="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" bind:checked={draft.financed.enabled} />
          Im Vergleich berücksichtigen
        </label>
        {#if draft.financed.enabled}
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="acq-fin-down" class="block text-xs font-semibold mb-1">Anzahlung (€)</label>
              <input id="acq-fin-down" type="number" step="500" min="0" class="fs-input" bind:value={draft.financed.downPayment} />
            </div>
            <div>
              <label for="acq-fin-rate" class="block text-xs font-semibold mb-1">Sollzins (%)</label>
              <input
                id="acq-fin-rate"
                type="number"
                step="0.01"
                min="0"
                max="30"
                class="fs-input"
                bind:value={() => toPct(draft.financed.nominalRate), (v) => (draft.financed.nominalRate = fromPct(v))}
              />
            </div>
            <div>
              <label for="acq-fin-term" class="block text-xs font-semibold mb-1">Laufzeit (Monate)</label>
              <input id="acq-fin-term" type="number" min="1" max="120" class="fs-input" bind:value={draft.financed.termMonths} />
            </div>
            <div>
              <label for="acq-fin-balloon" class="block text-xs font-semibold mb-1">Schlussrate (€)</label>
              <input id="acq-fin-balloon" type="number" step="500" min="0" class="fs-input" bind:value={draft.financed.balloonPayment} />
            </div>
            <div>
              <label for="acq-fin-fee" class="block text-xs font-semibold mb-1">Gebühren (€)</label>
              <input id="acq-fin-fee" type="number" step="10" min="0" class="fs-input" bind:value={draft.financed.oneTimeFee} />
            </div>
          </div>
          <label class="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" bind:checked={draft.financed.guaranteedBuyback} disabled={draft.financed.balloonPayment <= 0} />
            Rückgabe zur Schlussrate garantiert (3-Wege-Finanzierung)
          </label>
          {#if result}
            {@const fin = result.variants.find((v) => v.kind === 'financed')}
            {#if fin}
              <p class="text-xs tabular-nums" style="color: var(--color-muted);">
                Monatsrate: <strong style="color: var(--color-ink);">{formatEur(fin.monthlyRate, 2)}</strong>,
                Zinsen im Zeitraum: {formatEur(fin.interest, 0)}
              </p>
            {/if}
          {/if}
        {/if}
      </fieldset>

      <fieldset class="fs-card p-5 space-y-3" style="border-top: 4px solid {VARIANT_COLORS.lease};">
        <legend class="text-base font-semibold px-1">{ACQUISITION_VARIANT_LABELS.lease}</legend>
        <label class="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" bind:checked={draft.lease.enabled} />
          Im Vergleich berücksichtigen
        </label>
        {#if draft.lease.enabled}
          <div class="flex gap-4 text-xs">
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="acq-lease-kind" value="mileage" bind:group={draft.lease.kind} />
              Kilometerleasing
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="acq-lease-kind" value="residual_value" bind:group={draft.lease.kind} />
              Restwertleasing
            </label>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="acq-lease-rate" class="block text-xs font-semibold mb-1">Monatsrate (€)</label>
              <input id="acq-lease-rate" type="number" step="5" min="0" class="fs-input" bind:value={draft.lease.monthlyRate} />
            </div>
            <div>
              <label for="acq-lease-down" class="block text-xs font-semibold mb-1">Sonderzahlung (€)</label>
              <input id="acq-lease-down" type="number" step="500" min="0" class="fs-input" bind:value={draft.lease.downPayment} />
            </div>
            <div>
              <label for="acq-lease-fees" class="block text-xs font-semibold mb-1">Überführung, Zulassung (€)</label>
              <input id="acq-lease-fees" type="number" step="10" min="0" class="fs-input" bind:value={draft.lease.oneTimeFees} />
            </div>
            <div>
              <label for="acq-lease-damage" class="block text-xs font-semibold mb-1">Rückgabeschäden (€)</label>
              <input id="acq-lease-damage" type="number" step="50" min="0" class="fs-input" bind:value={draft.lease.expectedReturnDamages} />
            </div>
            {#if draft.lease.kind === 'mileage'}
              <div>
                <label for="acq-lease-km" class="block text-xs font-semibold mb-1">Vertrag (km/Jahr)</label>
                <input id="acq-lease-km" type="number" step="1000" min="0" class="fs-input" bind:value={draft.lease.contractedAnnualKm} />
              </div>
              <div>
                <label for="acq-lease-tol" class="block text-xs font-semibold mb-1">Freigrenze (km)</label>
                <input id="acq-lease-tol" type="number" step="500" min="0" class="fs-input" bind:value={draft.lease.toleranceKm} />
              </div>
              <div>
                <label for="acq-lease-excess" class="block text-xs font-semibold mb-1">Mehr-km (€/km)</label>
                <input id="acq-lease-excess" type="number" step="0.01" min="0" class="fs-input" bind:value={draft.lease.excessKmRate} />
              </div>
              <div>
                <label for="acq-lease-short" class="block text-xs font-semibold mb-1">Minder-km (€/km)</label>
                <input id="acq-lease-short" type="number" step="0.01" min="0" class="fs-input" bind:value={draft.lease.shortfallKmRate} />
              </div>
            {:else}
              <div>
                <label for="acq-lease-rv" class="block text-xs font-semibold mb-1">Kalkulierter Restwert (€)</label>
                <input id="acq-lease-rv" type="number" step="500" min="0" class="fs-input" bind:value={draft.lease.residualValue} />
              </div>
              <div>
                <label for="acq-lease-share" class="block text-xs font-semibold mb-1">Anteil Mehrerlös (%)</label>
                <input
                  id="acq-lease-share"
                  type="number"
                  step="5"
                  min="0"
                  max="100"
                  class="fs-input"
                  bind:value={() => toPct(draft.lease.surplusSharePct), (v) => (draft.lease.surplusSharePct = fromPct(v))}
                />
              </div>
            {/if}
          </div>
          <div class="flex gap-4 text-xs">
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="acq-lease-end" value="return" bind:group={draft.lease.endOption} />
              Rückgabe
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="acq-lease-end" value="buy" bind:group={draft.lease.endOption} />
              Übernahme (Kaufoption)
            </label>
          </div>
          {#if draft.lease.endOption === 'buy'}
            <div>
              <label for="acq-lease-buy" class="block text-xs font-semibold mb-1">Kaufpreis bei Übernahme (€)</label>
              <input id="acq-lease-buy" type="number" step="500" min="0" class="fs-input" bind:value={draft.lease.purchaseOptionPrice} />
            </div>
          {/if}
          {#if result}
            {@const lease = result.variants.find((v) => v.kind === 'lease')}
            {#if lease?.leaseSettlement && draft.lease.endOption === 'return'}
              {@const s = lease.leaseSettlement}
              <p class="text-xs tabular-nums" style="color: var(--color-muted);">
                Erwartete Schlussabrechnung: <strong style="color: var(--color-ink);">{formatEur(s.total, 0)}</strong>
                {#if draft.lease.kind === 'mileage'}
                  ({s.drivenKm.toLocaleString('de-DE')} km gefahren bei {s.contractedKm.toLocaleString('de-DE')} km Vertrag{#if s.excessKm > 0}, {s.excessKm.toLocaleString('de-DE')} Mehr-km{/if}{#if s.shortfallKm > 0}, {s.shortfallKm.toLocaleString('de-DE')} Minder-km{/if})
                {:else}
                  (Restwertdifferenz {formatEur(s.residualDifference, 0)}, Schäden {formatEur(s.damages, 0)})
                {/if}
              </p>
            {/if}
          {/if}
        {/if}
      </fieldset>
    </div>

    <!-- Sonstige Kosten -->
    <fieldset class="fs-card p-5 space-y-3">
      <legend class="text-base font-semibold px-1">Sonstige Kosten</legend>
      <p class="text-xs" style="color: var(--color-muted);">
        Beträge brutto, wie sie bezahlt werden. Häkchen je Variante: Vollkasko ist bei Leasing und
        Finanzierung meist Pflicht, ein Wartungspaket kann in der Leasingrate stecken.
        „Indexiert“ schreibt den Betrag jährlich mit {formatPercent(project.liquidity.inflationRate)} Inflation fort.
      </p>
      <div class="overflow-x-auto">
        <table class="w-full text-xs text-left border-collapse tabular-nums">
          <caption class="sr-only">Sonstige Kosten je Variante</caption>
          <thead>
            <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);">
              <th scope="col" class="py-2 pr-2">Posten</th>
              <th scope="col" class="py-2 px-2">Betrag (€)</th>
              <th scope="col" class="py-2 px-2">Intervall</th>
              <th scope="col" class="py-2 px-2">Monat</th>
              <th scope="col" class="py-2 px-2 text-center">Indexiert</th>
              <th scope="col" class="py-2 px-2 text-center">Enthält USt</th>
              {#each KINDS as k}
                <th scope="col" class="py-2 px-2 text-center">{ACQUISITION_VARIANT_LABELS[k]}</th>
              {/each}
              <th scope="col" class="py-2 pl-2"><span class="sr-only">Aktion</span></th>
            </tr>
          </thead>
          <tbody>
            {#each draft.costs as item, i (item.id)}
              <tr style="border-bottom: 1px solid var(--color-line);">
                <td class="py-1.5 pr-2 min-w-40">
                  <input type="text" class="fs-input" aria-label="Kostenposten {i + 1}: Bezeichnung" bind:value={item.label} />
                </td>
                <td class="py-1.5 px-2 min-w-24">
                  <input type="number" step="5" min="0" class="fs-input" aria-label="{item.label}: Betrag" bind:value={item.amount} />
                </td>
                <td class="py-1.5 px-2 min-w-28">
                  <select class="fs-input" aria-label="{item.label}: Intervall" bind:value={item.interval}>
                    <option value="monthly">monatlich</option>
                    <option value="annual">jährlich</option>
                    <option value="once">einmalig</option>
                  </select>
                </td>
                <td class="py-1.5 px-2 min-w-20">
                  <input
                    type="number"
                    min="0"
                    max="120"
                    class="fs-input"
                    aria-label="{item.label}: Monat der Einmalzahlung"
                    disabled={item.interval !== 'once'}
                    bind:value={item.month}
                  />
                </td>
                <td class="py-1.5 px-2 text-center">
                  <input type="checkbox" aria-label="{item.label}: indexiert" bind:checked={item.indexed} />
                </td>
                <td class="py-1.5 px-2 text-center">
                  <input type="checkbox" aria-label="{item.label}: enthält Umsatzsteuer" bind:checked={item.vatApplicable} />
                </td>
                {#each KINDS as k}
                  <td class="py-1.5 px-2 text-center">
                    <input
                      type="checkbox"
                      aria-label="{item.label}: gilt für {ACQUISITION_VARIANT_LABELS[k]}"
                      checked={item.appliesTo.includes(k)}
                      onchange={(e) => toggleApplies(i, k, (e.currentTarget as HTMLInputElement).checked)}
                    />
                  </td>
                {/each}
                <td class="py-1.5 pl-2 text-right">
                  <button
                    type="button"
                    class="underline cursor-pointer"
                    style="color: var(--color-danger);"
                    aria-label="{item.label} entfernen"
                    onclick={() => draft.costs.splice(i, 1)}
                  >
                    Entfernen
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <button type="button" class="fs-btn-secondary" onclick={addCostItem}>+ Kostenposten</button>
    </fieldset>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <span class="text-xs font-medium" style="color: var(--color-tilgung);" aria-live="polite">
        {#if savedMsg && !isDirty}{savedMsg}{:else if isDirty}Nicht gespeicherte Änderungen{/if}
      </span>
      <div class="flex gap-2">
        <button type="button" class="fs-btn-secondary" onclick={resetToDefaults}>Startwerte</button>
        <button type="submit" class="fs-btn-primary" disabled={!parsed.success}>Im Projekt speichern</button>
      </div>
    </div>
  </form>

  {#if result && result.variants.length > 0}
    <!-- Aufschlüsselung -->
    <div class="fs-card p-5 space-y-3 overflow-x-auto">
      <h2 class="text-base font-semibold">Aufschlüsselung über {result.horizonMonths} Monate</h2>
      <table class="w-full text-sm text-left border-collapse tabular-nums">
        <thead>
          <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);" class="text-xs">
            <th scope="col" class="py-2 pr-3">Posten</th>
            {#each result.variants as v (v.kind)}
              <th scope="col" class="py-2 px-3 text-right">{v.label}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each ROWS.filter((r) => isBusiness || !r.businessOnly) as row}
            <tr
              style="border-bottom: 1px solid var(--color-line);{row.info ? ' color: var(--color-muted);' : ''}"
              class={row.total ? 'font-semibold' : ''}
            >
              <th scope="row" class="py-1.5 pr-3 font-normal {row.info ? 'pl-4 text-xs' : ''} {row.total ? 'font-semibold' : ''}">
                {#if row.sign}<span aria-hidden="true" class="inline-block w-4">{row.sign}</span>{/if}{row.label}
              </th>
              {#each result.variants as v (v.kind)}
                <td class="py-1.5 px-3 text-right {row.info ? 'text-xs' : ''}">{formatEur(row.value(v), 0)}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="text-xs" style="color: var(--color-muted);">
        Zinseffekt: Jede Zahlung wird bis zum Laufzeitende mit {formatPercent(result.opportunityRate)}
        aufgezinst. Wer früher oder mehr zahlt, verliert diese Erträge; wer später zahlt, gewinnt sie.
      </p>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="lg:col-span-7">
        <LineChart
          title="Kumulierte Kosten"
          subtitle="Zahlungen inkl. Zinseffekt minus aktueller Fahrzeugwert und Restschuld"
          labels={chart.labels}
          series={chart.series}
          height={240}
        />
      </div>

      <div class="lg:col-span-5 fs-card p-5 space-y-3">
        <h2 class="text-base font-semibold">Kipppunkte</h2>
        <ul class="text-sm space-y-2">
          {#each result.breakEvenEndValue as be}
            <li>
              {#if be.endValue !== null}
                <strong>{ACQUISITION_VARIANT_LABELS[be.kind]}</strong> ist günstiger als Leasing, wenn das
                Fahrzeug nach {result.horizonMonths} Monaten mehr als
                <strong class="tabular-nums">{formatEur(be.endValue, 0)}</strong> wert ist (angesetzt:
                {formatEur(result.marketValueAtEnd, 0)}).
              {:else}
                Für {ACQUISITION_VARIANT_LABELS[be.kind]} gegen Leasing gibt es zwischen 0 und 300 % des
                angesetzten Fahrzeugwerts keinen Kipppunkt.
              {/if}
            </li>
          {/each}
          {#each result.breakEvenAnnualKm as be}
            <li>
              {#if be.annualKm !== null}
                Leasing bleibt gegenüber {ACQUISITION_VARIANT_LABELS[be.kind]} günstiger bis etwa
                <strong class="tabular-nums">{be.annualKm.toLocaleString('de-DE')} km</strong> pro Jahr.
              {:else}
                Die Fahrleistung kippt den Vergleich Leasing gegen {ACQUISITION_VARIANT_LABELS[be.kind]}
                zwischen 0 und 200.000 km pro Jahr nicht.
              {/if}
            </li>
          {/each}
          {#if result.breakEvenEndValue.length === 0}
            <li style="color: var(--color-muted);">Kipppunkte erscheinen, sobald Leasing und mindestens eine Kaufvariante aktiv sind.</li>
          {/if}
        </ul>

        <h3 class="text-sm font-semibold pt-2">Empfindlichkeit Fahrzeugwert</h3>
        <table class="w-full text-xs text-left border-collapse tabular-nums">
          <thead>
            <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);">
              <th scope="col" class="py-1.5 pr-2">Wert am Ende</th>
              {#each result.variants as v (v.kind)}
                <th scope="col" class="py-1.5 px-2 text-right">{v.label}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each result.sensitivity as row}
              {@const values = result.variants.map((v) => row.costs[v.kind] ?? 0)}
              {@const min = Math.min(...values)}
              <tr style="border-bottom: 1px solid var(--color-line);" class={row.valueScale === 1 ? 'font-semibold' : ''}>
                <th scope="row" class="py-1.5 pr-2 font-normal">
                  {formatEur(row.endValue, 0)} ({row.valueScale >= 1 ? '+' : '−'}{Math.round(Math.abs(row.valueScale - 1) * 100)} %)
                </th>
                {#each result.variants as v (v.kind)}
                  {@const cost = row.costs[v.kind] ?? 0}
                  <td class="py-1.5 px-2 text-right" style={cost === min ? 'color: var(--color-tilgung); font-weight: 600;' : ''}>
                    {formatEur(cost, 0)}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  {/if}
</section>
