<script lang="ts">
import { formatEur } from '../../lib/credit/format.ts';

let {
  label,
  interest,
  repayment,
}: {
  label: string;
  interest: number;
  repayment: number;
} = $props();

const total = $derived(Math.max(1, interest + repayment));
const interestPct = $derived(Math.min(100, Math.max(0, (interest / total) * 100)));
const repaymentPct = $derived(100 - interestPct);
</script>

<div class="space-y-1.5">
  <div class="flex items-center justify-between text-xs">
    <span class="font-medium">{label}</span>
    <span class="tabular-nums" style="color: var(--color-muted);">
      Gesamt: {formatEur(interest + repayment, 2)}
    </span>
  </div>
  <div
    class="w-full h-7 rounded-md overflow-hidden flex text-xs font-semibold text-white tabular-nums"
    role="img"
    aria-label="{label}: Zinsen {formatEur(interest, 0)}, Tilgung {formatEur(repayment, 0)}"
  >
    {#if interestPct > 0}
      <div
        class="flex items-center justify-center px-2 overflow-hidden whitespace-nowrap"
        style="width: {interestPct}%; background-color: var(--color-zinsen);"
      >
        {#if interestPct >= 14}{formatEur(interest, 0)}{/if}
      </div>
    {/if}
    {#if repaymentPct > 0}
      <div
        class="flex items-center justify-center px-2 overflow-hidden whitespace-nowrap"
        style="width: {repaymentPct}%; background-color: var(--color-tilgung);"
      >
        {#if repaymentPct >= 14}{formatEur(repayment, 0)}{/if}
      </div>
    {/if}
  </div>
</div>
