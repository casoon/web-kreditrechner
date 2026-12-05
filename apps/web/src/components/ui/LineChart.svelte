<script lang="ts">
import { formatCompactEur, formatEur } from '../../lib/credit/format.ts';

export interface ChartSeries {
  name: string;
  color: string;
  values: number[];
  dashed?: boolean;
}

let {
  title,
  subtitle = '',
  labels,
  series,
  height = 240,
  highlightLabel = '',
  headingLevel = 3,
}: {
  title: string;
  subtitle?: string;
  labels: string[];
  series: ChartSeries[];
  height?: number;
  highlightLabel?: string;
  /** Level of the title heading in the page outline. */
  headingLevel?: 2 | 3;
} = $props();

let showTable = $state(false);
let hoverIndex = $state<number | null>(null);

const padLeft = 58;
const padRight = 18;
const padTop = 18;
const padBottom = 30;
const viewWidth = 680;
const viewHeight = $derived(height);
const plotWidth = $derived(viewWidth - padLeft - padRight);
const plotHeight = $derived(viewHeight - padTop - padBottom);

const maxValue = $derived.by(() => {
  let max = 0;
  for (const s of series) {
    for (const v of s.values) {
      if (v > max) max = v;
    }
  }
  return max > 0 ? max : 1000;
});

const yTicks = $derived.by(() => {
  const step = Math.ceil(maxValue / 4 / 1000) * 1000 || maxValue / 4;
  return [0, step, step * 2, step * 3, step * 4];
});

const yMax = $derived(yTicks[yTicks.length - 1] || maxValue);

function xPos(idx: number): number {
  if (labels.length <= 1) return padLeft;
  return padLeft + (idx / (labels.length - 1)) * plotWidth;
}

function yPos(val: number): number {
  return padTop + plotHeight - (Math.max(0, val) / yMax) * plotHeight;
}

function pathFor(values: number[]): string {
  if (values.length === 0) return '';
  return values
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(v).toFixed(1)}`)
    .join(' ');
}

const highlightIdx = $derived(highlightLabel ? labels.findIndex((l) => l === highlightLabel) : -1);

const xTickIndices = $derived.by(() => {
  if (labels.length <= 6) return labels.map((_, i) => i);
  const step = Math.max(1, Math.floor((labels.length - 1) / 5));
  const indices: number[] = [];
  for (let i = 0; i < labels.length; i += step) {
    indices.push(i);
  }
  if (indices[indices.length - 1] !== labels.length - 1) {
    indices.push(labels.length - 1);
  }
  return indices;
});
</script>

<div class="fs-card p-5">
  <div class="flex flex-wrap items-start justify-between gap-2 mb-3">
    <div>
      <svelte:element this={`h${headingLevel}`} class="text-base font-semibold tracking-tight">{title}</svelte:element>
      {#if subtitle}
        <p class="text-xs mt-0.5" style="color: var(--color-muted);">{subtitle}</p>
      {/if}
    </div>
    <button
      type="button"
      class="text-xs px-2.5 py-1 rounded border cursor-pointer"
      style="border-color: var(--color-line); color: var(--color-muted);"
      onclick={() => (showTable = !showTable)}
    >
      {showTable ? 'Diagramm zeigen' : 'Als Tabelle'}
    </button>
  </div>

  {#if !showTable}
    <div class="relative">
      <svg
        viewBox="0 0 {viewWidth} {viewHeight}"
        class="w-full h-auto block"
        role="img"
        aria-label={title}
        onmouseleave={() => (hoverIndex = null)}
      >
        {#each yTicks as tick}
          <line
            x1={padLeft}
            y1={yPos(tick)}
            x2={viewWidth - padRight}
            y2={yPos(tick)}
            stroke="var(--color-line)"
            stroke-width="1"
          />
          <text
            x={padLeft - 8}
            y={yPos(tick) + 4}
            text-anchor="end"
            font-size="11"
            fill="var(--color-muted)"
            class="tabular-nums"
          >
            {formatCompactEur(tick)}
          </text>
        {/each}

        {#if highlightIdx >= 0}
          <line
            x1={xPos(highlightIdx)}
            y1={padTop}
            x2={xPos(highlightIdx)}
            y2={padTop + plotHeight}
            stroke="var(--color-zinsen)"
            stroke-width="1.5"
            stroke-dasharray="4 3"
          />
        {/if}

        {#each series as s}
          <path
            d={pathFor(s.values)}
            fill="none"
            stroke={s.color}
            stroke-width="2.5"
            stroke-dasharray={s.dashed ? '6 4' : undefined}
            stroke-linejoin="round"
            stroke-linecap="round"
          />
        {/each}

        {#if hoverIndex !== null && hoverIndex < labels.length}
          <line
            x1={xPos(hoverIndex)}
            y1={padTop}
            x2={xPos(hoverIndex)}
            y2={padTop + plotHeight}
            stroke="var(--color-muted)"
            stroke-width="1"
            stroke-dasharray="3 3"
          />
          {#each series as s}
            {#if s.values[hoverIndex] !== undefined}
              <circle
                cx={xPos(hoverIndex)}
                cy={yPos(s.values[hoverIndex] ?? 0)}
                r="4"
                fill={s.color}
                stroke="var(--color-card)"
                stroke-width="1.5"
              />
            {/if}
          {/each}
        {/if}

        {#each labels as _, idx}
          <rect
            x={xPos(idx) - plotWidth / Math.max(2, labels.length * 2)}
            y={padTop}
            width={plotWidth / Math.max(1, labels.length)}
            height={plotHeight}
            fill="transparent"
            role="presentation"
            onmouseenter={() => (hoverIndex = idx)}
          />
        {/each}

        {#each xTickIndices as idx}
          <text
            x={xPos(idx)}
            y={viewHeight - 8}
            text-anchor="middle"
            font-size="11"
            fill="var(--color-muted)"
            class="tabular-nums"
          >
            {labels[idx]}
          </text>
        {/each}
      </svg>

      {#if hoverIndex !== null && labels[hoverIndex]}
        <div
          class="mt-2 px-3 py-2 rounded text-xs flex flex-wrap items-center gap-4 tabular-nums"
          style="background-color: var(--color-card-subtle); border: 1px solid var(--color-line);"
        >
          <span class="font-semibold">Jahr {labels[hoverIndex]}</span>
          {#each series as s}
            <span class="inline-flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-sm inline-block" style="background-color: {s.color};"></span>
              <span>{s.name}:</span>
              <strong>{formatEur(s.values[hoverIndex] ?? 0, 0)}</strong>
            </span>
          {/each}
        </div>
      {/if}

      <div class="mt-3 flex flex-wrap gap-4 text-xs" style="color: var(--color-muted);">
        {#each series as s}
          <span class="inline-flex items-center gap-1.5">
            <span class="w-3 h-2.5 rounded-sm inline-block" style="background-color: {s.color};"></span>
            <span>{s.name}</span>
          </span>
        {/each}
      </div>
    </div>
  {:else}
    <div class="overflow-x-auto max-h-64">
      <table class="w-full text-xs text-left border-collapse tabular-nums">
        <thead>
          <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);">
            <th class="py-1.5 pr-3">Jahr</th>
            {#each series as s}
              <th class="py-1.5 px-2 text-right">{s.name}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each labels as label, i}
            <tr style="border-bottom: 1px solid var(--color-line);">
              <td class="py-1.5 pr-3 font-medium">{label}</td>
              {#each series as s}
                <td class="py-1.5 px-2 text-right">{formatEur(s.values[i] ?? 0, 0)}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
