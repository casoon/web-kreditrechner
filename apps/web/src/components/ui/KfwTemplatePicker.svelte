<script lang="ts">
import { onMount } from 'svelte';
import { formatDateDe, formatPercent } from '../../lib/credit/format.ts';
import {
  applyKfwTemplate,
  getKfwSource,
  isProgrammeAvailableAt,
  type KfwCatalog,
  type KfwTemplateResult,
  loadKfwCatalog,
  nearestKfwRates,
  resolveKfwRate,
} from '../../lib/credit/kfw.ts';
import { DATA_QUALITY_LABELS, type Loan } from '../../lib/credit/types.ts';

let {
  loan,
  getBaseLoan,
  onApplied,
}: {
  /** Gespeicherter Stand des Darlehens (für Vorbelegung) */
  loan: Loan;
  /** Darlehen mit den aktuellen Eingaben des Editors */
  getBaseLoan: () => Loan;
  onApplied: (next: Loan) => void;
} = $props();

const FIELD_LABELS: Record<string, string> = {
  contractDate: 'Datum der Zusage',
  termMonths: 'Gesamtlaufzeit',
  gracePeriodMonths: 'Tilgungsfreie Monate',
  payInterestDuringGrace: 'Zinszahlung in der Anlaufzeit',
  paymentInterval: 'Zahlungsweise',
  firstPaymentDate: 'Erste Zahlung',
  repaymentStartDate: 'Tilgungsbeginn',
  fixedRateEndDate: 'Zinsbindung bis',
  nominalRate: 'Sollzins',
  effectiveAnnualRate: 'Effektivzins',
  monthlyPayment: 'Monatliche Rate',
  specialRepaymentRight: 'Sondertilgungsrecht',
};

let catalog = $state<KfwCatalog | null>(null);
let loadError = $state('');
let programmeId = $state('');
let variantId = $state('');
let contractDate = $state('');
let termYears = $state(0);
let graceYears = $state(0);
let result = $state<KfwTemplateResult | null>(null);

const programme = $derived(catalog?.programmes.find((p) => p.id === programmeId));
const variant = $derived(programme?.variants.find((v) => v.id === variantId));
const activeProgrammes = $derived(catalog?.programmes.filter((p) => p.status === 'active') ?? []);
const discontinuedProgrammes = $derived(
  catalog?.programmes.filter((p) => p.status === 'discontinued') ?? []
);

onMount(() => {
  loadKfwCatalog()
    .then((loaded) => {
      catalog = loaded;
      // Vorbelegung: zuletzt übernommene Vorlage, sonst erstes Programm mit Standardwerten
      const ref = loan.kfwTemplate;
      const p = loaded.programmes.find((x) => x.id === ref?.programmeId) ?? loaded.programmes[0];
      const v = p?.variants.find((x) => x.id === ref?.variantId) ?? p?.variants[0];
      programmeId = p?.id ?? '';
      variantId = v?.id ?? '';
      contractDate = ref?.contractDate ?? loan.contractDate ?? loaded.stand;
      termYears =
        ref && loan.termMonths ? Math.round(loan.termMonths / 12) : (v?.defaultTermYears ?? 0);
      graceYears = v?.defaultGraceYears ?? 0;
    })
    .catch(() => {
      loadError = 'Die KfW-Programmdaten konnten nicht geladen werden.';
    });
});

function resetVariantDefaults() {
  const v = programme?.variants.find((x) => x.id === variantId) ?? programme?.variants[0];
  if (!v) return;
  variantId = v.id;
  termYears = v.defaultTermYears;
  graceYears = v.defaultGraceYears;
}

function onProgrammeChange() {
  variantId = '';
  result = null;
  resetVariantDefaults();
}

function onVariantChange() {
  result = null;
  resetVariantDefaults();
}

const validDate = $derived(/^\d{4}-\d{2}-\d{2}$/.test(contractDate));
const resolved = $derived(
  catalog && programme && variant && validDate
    ? resolveKfwRate(catalog, programme.id, variant.id, contractDate)
    : null
);
const rateSource = $derived(
  catalog && resolved ? getKfwSource(catalog, resolved.rate.sourceRef) : undefined
);
const nearest = $derived(
  catalog && programme && variant && validDate && !resolved
    ? nearestKfwRates(catalog, programme.id, variant.id, contractDate)
    : null
);
const available = $derived(
  programme && validDate ? isProgrammeAvailableAt(programme, contractDate) : true
);
const programmeSources = $derived(
  catalog && programme
    ? programme.sourceRefs
        .filter((id) => id !== 'Q1')
        .map((id) => getKfwSource(catalog as KfwCatalog, id))
        .filter((s) => s !== undefined)
    : []
);

function fixedRateText(years: number | null): string {
  return years === null ? 'über die gesamte Laufzeit' : `${years} Jahre`;
}

function apply() {
  if (!catalog || !programme || !variant || !validDate) return;
  const next = applyKfwTemplate(catalog, getBaseLoan(), {
    programmeId: programme.id,
    variantId: variant.id,
    contractDate,
    termYears: Number(termYears) || variant.defaultTermYears,
    graceYears: Number(graceYears) || variant.minGraceYears,
  });
  result = next;
  onApplied(next.loan);
}
</script>

<fieldset
  class="rounded-md p-4 space-y-3"
  style="border: 1px solid var(--color-line); background-color: var(--color-card-subtle);"
>
  <legend class="text-sm font-semibold px-1">KfW-Programmvorlage</legend>
  <p class="text-xs" style="color: var(--color-muted);">
    Füllt die Eckdaten eines KfW-Programms vor, auch rückwirkend zum Datum der Zusage. Die Werte
    bleiben änderbar und gelten als geplant oder abgeleitet, nie als bestätigt. Bestätigte Felder
    werden nicht überschrieben.
  </p>

  {#if !catalog}
    <p class="text-xs" role="status">{loadError || 'KfW-Programmdaten werden geladen …'}</p>
  {:else}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div class="sm:col-span-2">
        <label for="kfw-programme" class="block text-xs font-semibold mb-1">Förderprogramm</label>
        <select id="kfw-programme" class="fs-input" bind:value={programmeId} onchange={onProgrammeChange}>
          <optgroup label="Aktuelle Programme">
            {#each activeProgrammes as p}
              <option value={p.id}>{p.number} – {p.name}</option>
            {/each}
          </optgroup>
          <optgroup label="Eingestellt (für ältere Verträge)">
            {#each discontinuedProgrammes as p}
              <option value={p.id}>{p.number} – {p.name}</option>
            {/each}
          </optgroup>
        </select>
      </div>
      <div class="sm:col-span-2">
        <label for="kfw-variant" class="block text-xs font-semibold mb-1">Laufzeitvariante</label>
        <select id="kfw-variant" class="fs-input" bind:value={variantId} onchange={onVariantChange}>
          {#each programme?.variants ?? [] as v}
            <option value={v.id}>{v.label}</option>
          {/each}
        </select>
      </div>
      <div>
        <label for="kfw-contract-date" class="block text-xs font-semibold mb-1">Datum der Zusage</label>
        <input
          id="kfw-contract-date"
          type="date"
          class="fs-input"
          bind:value={contractDate}
          aria-describedby="kfw-contract-date-hint"
          required
        />
        <p id="kfw-contract-date-hint" class="text-xs mt-1" style="color: var(--color-muted);">
          Bestimmt Sollzins und Ende der Zinsbindung. Je nach Programm gilt der Satz bei
          Antragseingang oder Zusage.
        </p>
      </div>
      {#if variant}
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="kfw-term" class="block text-xs font-semibold mb-1">Laufzeit (Jahre)</label>
            <input
              id="kfw-term"
              type="number"
              class="fs-input"
              min={variant.minTermYears}
              max={variant.maxTermYears}
              bind:value={termYears}
            />
          </div>
          <div>
            <label for="kfw-grace" class="block text-xs font-semibold mb-1">Tilgungsfreie Jahre</label>
            <input
              id="kfw-grace"
              type="number"
              class="fs-input"
              min={variant.minGraceYears}
              max={variant.maxGraceYears}
              bind:value={graceYears}
            />
          </div>
        </div>
      {/if}
    </div>

    {#if programme && variant}
      <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
        <div>
          <dt class="font-semibold">Zweck</dt>
          <dd style="color: var(--color-muted);">{programme.purpose}</dd>
        </div>
        <div>
          <dt class="font-semibold">Höchstbetrag</dt>
          <dd style="color: var(--color-muted);">
            {programme.maxAmountNote}
          </dd>
        </div>
        <div>
          <dt class="font-semibold">Laufzeit und Anlaufjahre</dt>
          <dd style="color: var(--color-muted);">
            {variant.minTermYears}–{variant.maxTermYears} Jahre, {variant.minGraceYears}–{variant.maxGraceYears}
            tilgungsfreie Jahre. {programme.graceNote ?? ''}
          </dd>
        </div>
        <div>
          <dt class="font-semibold">Zinsbindung</dt>
          <dd style="color: var(--color-muted);">{fixedRateText(variant.fixedRateYears)}</dd>
        </div>
        <div class="sm:col-span-2">
          <dt class="font-semibold">Sondertilgung</dt>
          <dd style="color: var(--color-muted);">{programme.specialRepayment.note}</dd>
        </div>
        <div class="sm:col-span-2">
          <dt class="font-semibold">Sollzins am {formatDateDe(contractDate)}</dt>
          <dd data-testid="kfw-rate">
            {#if resolved}
              <strong class="tabular-nums">{formatPercent(resolved.rate.nominalRate)}</strong>
              {#if resolved.rate.effectiveRate !== undefined}
                <span class="tabular-nums">(effektiv {formatPercent(resolved.rate.effectiveRate)})</span>
              {/if}
              {#if resolved.basis === 'current'}
                <span class="block mt-0.5">
                  Das Datum liegt nach dem Stand der Daten ({formatDateDe(catalog.stand)}). Angezeigt
                  ist der zuletzt veröffentlichte Satz; er wird als geplant übernommen.
                </span>
              {/if}
              <span class="block mt-0.5" style="color: var(--color-muted);">
                Belegt vom {formatDateDe(resolved.rate.validFrom)} bis {formatDateDe(resolved.rate.validTo)}{#if rateSource}. Quelle:
                  <a href={rateSource.url} class="underline" rel="noopener noreferrer" target="_blank">{rateSource.title}<span class="sr-only"> (öffnet in neuem Tab)</span></a>{/if}
              </span>
            {:else}
              <span class="font-semibold">Für dieses Datum ist kein Sollzins belegt; er wird nicht vorbelegt.</span>
              <span class="block mt-0.5" style="color: var(--color-muted);">
                Für diesen Zeitraum ist keine Fassung des KfW-Konditionenanzeigers archiviert, oder die
                Variante wurde zu diesem Datum nicht angeboten. Bitte den Sollzins aus dem Kreditvertrag
                eintragen.
              </span>
              {#if nearest?.before || nearest?.after}
                <span class="block mt-0.5 tabular-nums" style="color: var(--color-muted);">
                  Nächste belegte Werte:
                  {#if nearest.before}{formatPercent(nearest.before.nominalRate)} bis {formatDateDe(nearest.before.validTo)}{/if}{#if nearest.before && nearest.after}{'; '}{/if}{#if nearest.after}{formatPercent(nearest.after.nominalRate)} ab {formatDateDe(nearest.after.validFrom)}{/if}
                </span>
              {/if}
            {/if}
          </dd>
        </div>
      </dl>

      {#if !available}
        <p class="text-xs p-2 rounded" style="background-color: var(--color-zinsen-soft);">
          Programm {programme.number} war am {formatDateDe(contractDate)} nicht im Angebot der KfW
          {#if programme.availableFrom}(ab {formatDateDe(programme.availableFrom)}){:else if programme.availableUntil}(bis {formatDateDe(programme.availableUntil)}){/if}.
        </p>
      {/if}

      <p class="text-xs" style="color: var(--color-muted);">
        {catalog.notice} Stand der Daten: {formatDateDe(catalog.stand)}.
        {#if programmeSources.length > 0}
          Programmbedingungen:
          {#each programmeSources as s, i}{#if i > 0}{'; '}{/if}<a href={s.url} class="underline" rel="noopener noreferrer" target="_blank">{s.title}<span class="sr-only"> (öffnet in neuem Tab)</span></a>{/each}.
        {/if}
      </p>

      <div class="flex justify-end">
        <button type="button" class="fs-btn-secondary" onclick={apply} disabled={!validDate}>
          Vorlage übernehmen
        </button>
      </div>
    {/if}
  {/if}

  <div role="status" aria-live="polite" class="text-xs">
    {#if result}
      <p class="font-semibold">Vorlage übernommen und lokal gespeichert.</p>
      <ul class="mt-1 space-y-0.5">
        {#each Object.entries(result.applied) as [field, quality]}
          <li>{FIELD_LABELS[field] ?? field}: {DATA_QUALITY_LABELS[quality]}</li>
        {/each}
      </ul>
      {#if result.keptConfirmed.length > 0}
        <p class="mt-1">
          Nicht überschrieben, weil bestätigt:
          {result.keptConfirmed.map((f) => FIELD_LABELS[f] ?? f).join(', ')}.
        </p>
      {/if}
      {#each result.warnings as w}
        <p class="mt-1 font-semibold">{w}</p>
      {/each}
    {/if}
  </div>
</fieldset>
