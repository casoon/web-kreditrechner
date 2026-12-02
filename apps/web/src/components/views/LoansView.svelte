<script lang="ts">
import { buildScheduleTableRows } from '../../lib/credit/display.ts';
import { exportScheduleToCsv } from '../../lib/credit/export.ts';
import { formatDateDe, formatEur, formatPercent } from '../../lib/credit/format.ts';
import {
  DATA_QUALITY_LABELS,
  EVENT_TYPE_LABELS,
  type EventType,
  type FinancingEvent,
  type FinancingProject,
  LOAN_TYPE_LABELS,
  type Loan,
  type LoanType,
  type ProjectScheduleResult,
  type StichtagSnapshot,
} from '../../lib/credit/types.ts';
import KfwTemplatePicker from '../ui/KfwTemplatePicker.svelte';

let {
  project,
  schedule,
  snapshot,
  onUpdateProject,
}: {
  project: FinancingProject;
  schedule: ProjectScheduleResult;
  snapshot: StichtagSnapshot;
  onUpdateProject: (next: FinancingProject) => void;
} = $props();

let subTab = $state<'contracts' | 'schedule' | 'events'>('contracts');
let selectedLoanId = $state<string>('');
let groupByYear = $state(true);

const activeLoanId = $derived(selectedLoanId || project.loans[0]?.id || '');
const selectedLoan = $derived(project.loans.find((l) => l.id === activeLoanId) ?? project.loans[0]);

// Local editor fields synchronized when selectedLoan changes
let editName = $state('');
let editLender = $state('');
let editType = $state<LoanType>('annuity');
let editPrincipal = $state(0);
let editNominalRatePct = $state(0);
let editMonthlyPayment = $state(0);
let editFirstPaymentDate = $state('');
let editFixedRateEndDate = $state('');
let editGraceMonths = $state(0);
let editTermMonths = $state<string>('');
let editBalloon = $state<string>('');
let editBankDate = $state('');
let editBankBalance = $state<string>('');
let editStatus = $state<Loan['status']>('active');
let saveFeedback = $state('');

// New event form state
let newEventType = $state<EventType>('special_repayment');
let newEventDate = $state('2028-01-15');
let newEventAmount = $state(5000);
let newEventRatePct = $state(3.5);
let newEventPayment = $state(0);
let newEventStatus = $state<FinancingEvent['status']>('planned');

$effect(() => {
  if (!selectedLoan) return;
  editName = selectedLoan.name;
  editLender = selectedLoan.lender;
  editType = selectedLoan.type;
  editPrincipal = selectedLoan.principal;
  editNominalRatePct = Number(((selectedLoan.nominalRate ?? 0) * 100).toFixed(3));
  editMonthlyPayment = selectedLoan.monthlyPayment ?? 0;
  editFirstPaymentDate = selectedLoan.firstPaymentDate ?? '';
  editFixedRateEndDate = selectedLoan.fixedRateEndDate ?? '';
  editGraceMonths = selectedLoan.gracePeriodMonths;
  editTermMonths = selectedLoan.termMonths !== undefined ? String(selectedLoan.termMonths) : '';
  editBalloon =
    selectedLoan.balloonPayment !== undefined ? String(selectedLoan.balloonPayment) : '';
  editBankDate = selectedLoan.bankSnapshot?.date ?? '';
  editBankBalance =
    selectedLoan.bankSnapshot !== undefined ? String(selectedLoan.bankSnapshot.balance) : '';
  editStatus = selectedLoan.status;
  saveFeedback = '';
});

/** Darlehen mit den aktuellen Eingaben des Editors */
function buildLoanFromEditor(base: Loan): Loan {
  const bankBalanceNum = editBankBalance.trim() !== '' ? Number(editBankBalance) : undefined;
  const termNum = String(editTermMonths).trim() !== '' ? Math.round(Number(editTermMonths)) : 0;
  const balloonNum = String(editBalloon).trim() !== '' ? Number(editBalloon) : 0;
  return {
    ...base,
    name: editName.trim() || base.name,
    lender: editLender.trim(),
    type: editType,
    status: editStatus,
    principal: Math.max(0, Number(editPrincipal) || 0),
    nominalRate: Math.max(0, (Number(editNominalRatePct) || 0) / 100),
    monthlyPayment: Math.max(0, Number(editMonthlyPayment) || 0),
    firstPaymentDate: editFirstPaymentDate || undefined,
    fixedRateEndDate: editFixedRateEndDate || undefined,
    gracePeriodMonths: Math.max(0, Math.round(Number(editGraceMonths) || 0)),
    termMonths: termNum > 0 ? termNum : undefined,
    balloonPayment: editType === 'balloon' && balloonNum > 0 ? balloonNum : undefined,
    bankSnapshot:
      bankBalanceNum !== undefined && !Number.isNaN(bankBalanceNum) && editBankDate
        ? {
            date: editBankDate,
            balance: Math.max(0, bankBalanceNum),
            sourceNote: 'Manuell erfasster Bankauszug',
          }
        : undefined,
  };
}

function storeLoan(updated: Loan) {
  onUpdateProject({
    ...project,
    loans: project.loans.map((l) => (l.id === updated.id ? updated : l)),
  });
}

function saveSelectedLoan(e: Event) {
  e.preventDefault();
  if (!selectedLoan) return;
  storeLoan(buildLoanFromEditor(selectedLoan));
  saveFeedback = 'Änderungen lokal gespeichert.';
}

function addNewLoan() {
  const newId = `loan-${Date.now()}`;
  const newLoan: Loan = {
    id: newId,
    name: `Neues Darlehen ${project.loans.length + 1}`,
    lender: '',
    type: 'annuity',
    status: 'active',
    historicalScheduleMode: 'full',
    principal: 50000,
    firstPaymentDate: '2027-01-31',
    nominalRate: 0.035,
    monthlyPayment: 350,
    fixedRateEndDate: '2037-01-31',
    paymentInterval: 'monthly',
    gracePeriodMonths: 0,
    payInterestDuringGrace: true,
    oneTimeFee: 0,
    recurringFee: 0,
    specialRepaymentRight: { enabled: true, maxAnnualPercent: 0.05 },
    allowRepaymentRateChange: false,
    allowNegativeAmortization: false,
    events: [],
    provenance: { principal: 'confirmed' },
  };
  onUpdateProject({ ...project, loans: [...project.loans, newLoan] });
  selectedLoanId = newId;
}

function deleteSelectedLoan() {
  if (!selectedLoan || project.loans.length <= 1) return;
  const remaining = project.loans.filter((l) => l.id !== selectedLoan.id);
  onUpdateProject({ ...project, loans: remaining });
  selectedLoanId = remaining[0]?.id ?? '';
}

function addEventToSelectedLoan(e: Event) {
  e.preventDefault();
  if (!selectedLoan) return;
  const ev: FinancingEvent = {
    id: `ev-${Date.now()}`,
    type: newEventType,
    date: newEventDate,
    status: newEventStatus,
    label: EVENT_TYPE_LABELS[newEventType],
    amount:
      newEventType === 'special_repayment' || newEventType === 'partial_redemption'
        ? Math.max(0, Number(newEventAmount) || 0)
        : undefined,
    newNominalRate:
      newEventType === 'interest_change' ||
      newEventType === 'prolongation' ||
      newEventType === 'refinancing'
        ? Math.max(0, (Number(newEventRatePct) || 0) / 100)
        : undefined,
    newMonthlyPayment:
      newEventPayment > 0 &&
      (newEventType === 'rate_change' ||
        newEventType === 'prolongation' ||
        newEventType === 'refinancing')
        ? Number(newEventPayment)
        : undefined,
  };
  const updated: Loan = { ...selectedLoan, events: [...selectedLoan.events, ev] };
  onUpdateProject({
    ...project,
    loans: project.loans.map((l) => (l.id === updated.id ? updated : l)),
  });
}

function removeEvent(eventId: string) {
  if (!selectedLoan) return;
  const updated: Loan = {
    ...selectedLoan,
    events: selectedLoan.events.filter((ev) => ev.id !== eventId),
  };
  onUpdateProject({
    ...project,
    loans: project.loans.map((l) => (l.id === updated.id ? updated : l)),
  });
}

const selectedLoanResult = $derived(
  selectedLoan ? schedule.loanResults[selectedLoan.id] : undefined
);
const scheduleRows = $derived(
  selectedLoanResult ? buildScheduleTableRows(selectedLoanResult.periods, groupByYear) : []
);

function downloadCsv() {
  if (!selectedLoan || !selectedLoanResult) return;
  const csv = exportScheduleToCsv(selectedLoanResult.periods, selectedLoan.name);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tilgungsplan-${selectedLoan.name.toLowerCase().replaceAll(/\s+/g, '-')}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const activeLoanCount = $derived(project.loans.filter((l) => l.status === 'active').length);
const paidOffCount = $derived(project.loans.filter((l) => l.status === 'paid_off').length);
</script>

<section class="space-y-5" aria-labelledby="loans-heading">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 id="loans-heading" class="text-2xl font-bold tracking-tight">Darlehen verwalten</h1>
      <p class="text-sm mt-0.5" style="color: var(--color-muted);">
        {activeLoanCount} aktiv · {paidOffCount} vollständig getilgt · Bestätigte Werte haben Vorrang vor Schätzungen
      </p>
    </div>
    <button type="button" class="fs-btn-primary" onclick={addNewLoan}>+ Darlehen</button>
  </div>

  <!-- Sub-navigation tabs -->
  <div class="flex flex-wrap gap-2 border-b pb-2" style="border-color: var(--color-line);">
    {#each [
      { id: 'contracts', label: 'Verträge & Editor' },
      { id: 'schedule', label: 'Tilgungspläne' },
      { id: 'events', label: 'Ereignisse & Phasen' },
    ] as tab}
      <button
        type="button"
        class="px-3 py-1.5 rounded-md text-sm font-medium cursor-pointer"
        style={subTab === tab.id
          ? 'background-color: var(--color-tilgung); color: #fff;'
          : 'color: var(--color-muted);'}
        onclick={() => (subTab = tab.id as typeof subTab)}
      >
        {tab.label}
      </button>
    {/each}
  </div>

  <!-- Vertragsübersicht table -->
  <div class="fs-card p-5 overflow-x-auto">
    <h2 class="text-base font-semibold mb-3">Vertragsübersicht</h2>
    <table class="w-full text-sm text-left border-collapse tabular-nums">
      <thead>
        <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);" class="text-xs">
          <th class="py-2 pr-4">Darlehen</th>
          <th class="py-2 px-3 text-right">Restschuld</th>
          <th class="py-2 px-3 text-right">Sollzins</th>
          <th class="py-2 px-3 text-right">Rate / Monat</th>
          <th class="py-2 px-3">Zinsbindung bis</th>
          <th class="py-2 pl-3">Status</th>
        </tr>
      </thead>
      <tbody>
        {#each project.loans as loan}
          {@const snap = snapshot.activeLoans.find((a) => a.loanId === loan.id)}
          <tr
            class="cursor-pointer transition-colors"
            style="border-bottom: 1px solid var(--color-line); background-color: {loan.id === activeLoanId ? 'var(--color-tilgung-soft)' : 'transparent'};"
            onclick={() => (selectedLoanId = loan.id)}
          >
            <td class="py-2.5 pr-4 font-semibold">
              {loan.name}
              <span class="block text-xs font-normal" style="color: var(--color-muted);">
                {LOAN_TYPE_LABELS[loan.type]}
              </span>
            </td>
            <td class="py-2.5 px-3 text-right font-medium">
              {formatEur(snap?.balance ?? 0, 0)}
            </td>
            <td class="py-2.5 px-3 text-right">
              {loan.status === 'paid_off' ? '—' : formatPercent(snap?.nominalRate ?? loan.nominalRate ?? 0)}
            </td>
            <td class="py-2.5 px-3 text-right">
              {formatEur(snap?.monthlyPayment ?? loan.monthlyPayment ?? 0, 2)}
            </td>
            <td class="py-2.5 px-3">
              {loan.fixedRateEndDate ? formatDateDe(loan.fixedRateEndDate) : '—'}
            </td>
            <td class="py-2.5 pl-3">
              <span class="fs-badge {loan.status === 'paid_off' ? 'fs-badge-paid_off' : 'fs-badge-confirmed'}">
                {loan.status === 'paid_off' ? 'Getilgt' : 'Aktiv'}
              </span>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  {#if subTab === 'contracts' && selectedLoan}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <!-- Contract editor -->
      <form class="lg:col-span-8 fs-card p-5 space-y-4" onsubmit={saveSelectedLoan}>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold">Vertrag bearbeiten / {selectedLoan.name}</h2>
            <p class="text-xs" style="color: var(--color-muted);">
              Eingaben und Herkunft der Daten
            </p>
          </div>
          {#if project.loans.length > 1}
            <button
              type="button"
              class="text-xs px-2.5 py-1 rounded border cursor-pointer"
              style="border-color: var(--color-danger); color: var(--color-danger);"
              onclick={deleteSelectedLoan}
            >
              Darlehen entfernen
            </button>
          {/if}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label for="loan-name" class="block text-xs font-semibold mb-1">Bezeichnung</label>
            <input id="loan-name" type="text" class="fs-input" bind:value={editName} required />
          </div>
          <div>
            <label for="loan-type" class="block text-xs font-semibold mb-1">Kreditart</label>
            <select id="loan-type" class="fs-input" bind:value={editType}>
              {#each Object.entries(LOAN_TYPE_LABELS) as [k, label]}
                <option value={k}>{label}</option>
              {/each}
            </select>
          </div>
          <div>
            <label for="loan-principal" class="block text-xs font-semibold mb-1">Darlehensbetrag (€)</label>
            <input id="loan-principal" type="number" step="100" min="0" class="fs-input" bind:value={editPrincipal} />
          </div>
          <div>
            <label for="loan-rate" class="block text-xs font-semibold mb-1">Nominaler Sollzins (%)</label>
            <input id="loan-rate" type="number" step="0.01" min="0" max="30" class="fs-input" bind:value={editNominalRatePct} />
          </div>
          <div>
            <label for="loan-payment" class="block text-xs font-semibold mb-1">Monatliche Rate (€)</label>
            <input id="loan-payment" type="number" step="0.01" min="0" class="fs-input" bind:value={editMonthlyPayment} />
          </div>
          <div>
            <label for="loan-first-date" class="block text-xs font-semibold mb-1">Erste Tilgungsrate</label>
            <input id="loan-first-date" type="date" class="fs-input" bind:value={editFirstPaymentDate} />
          </div>
          <div>
            <label for="loan-fixed-end" class="block text-xs font-semibold mb-1">Zinsbindung bis</label>
            <input id="loan-fixed-end" type="date" class="fs-input" bind:value={editFixedRateEndDate} />
          </div>
          <div>
            <label for="loan-grace" class="block text-xs font-semibold mb-1">Tilgungsfreie Monate</label>
            <input id="loan-grace" type="number" min="0" max="120" class="fs-input" bind:value={editGraceMonths} />
          </div>
          {#if editType === 'kfw'}
            <div>
              <label for="loan-term" class="block text-xs font-semibold mb-1">Gesamtlaufzeit (Monate)</label>
              <input id="loan-term" type="number" min="1" max="480" class="fs-input" bind:value={editTermMonths} />
            </div>
          {/if}
          {#if editType === 'balloon'}
            <div>
              <label for="loan-term" class="block text-xs font-semibold mb-1">Laufzeit bis Schlussrate (Monate)</label>
              <input id="loan-term" type="number" min="1" max="120" class="fs-input" bind:value={editTermMonths} />
            </div>
            <div>
              <label for="loan-balloon" class="block text-xs font-semibold mb-1">Schlussrate (€)</label>
              <input id="loan-balloon" type="number" step="100" min="0" class="fs-input" bind:value={editBalloon} />
            </div>
          {/if}
          <div>
            <label for="loan-bank-bal" class="block text-xs font-semibold mb-1">Bank-Restschuld (€, optional)</label>
            <input id="loan-bank-bal" type="number" step="0.01" min="0" placeholder="Noch nicht erfasst" class="fs-input" bind:value={editBankBalance} />
          </div>
          <div>
            <label for="loan-bank-date" class="block text-xs font-semibold mb-1">Stichtag Bankauszug</label>
            <input id="loan-bank-date" type="date" class="fs-input" bind:value={editBankDate} />
          </div>
        </div>

        {#if editType === 'kfw'}
          {#key selectedLoan.id}
            <KfwTemplatePicker
              loan={selectedLoan}
              getBaseLoan={() => buildLoanFromEditor(selectedLoan)}
              onApplied={storeLoan}
            />
          {/key}
        {/if}

        <div class="flex items-center justify-between pt-2">
          <span class="text-xs font-medium" style="color: var(--color-tilgung);">{saveFeedback}</span>
          <button type="submit" class="fs-btn-primary">Speichern</button>
        </div>
      </form>

      <!-- Data Quality Panel -->
      <div class="lg:col-span-4 fs-card p-5 space-y-4">
        <h2 class="text-base font-semibold">Datenqualität</h2>
        <div class="space-y-3 text-xs">
          <div>
            <span class="fs-badge fs-badge-confirmed mb-1">{DATA_QUALITY_LABELS.confirmed}</span>
            <p style="color: var(--color-muted);" class="mt-1">
              Bank-Restschulden mit Stichtag, bestätigte Zinsbindungsdaten und dokumentierte Zahlungen.
            </p>
          </div>
          <div>
            <span class="fs-badge fs-badge-derived mb-1">{DATA_QUALITY_LABELS.derived}</span>
            <p style="color: var(--color-muted);" class="mt-1">
              Abgeleitete Sollzinssätze oder fehlende Eckdaten werden automatisch transparent markiert.
            </p>
          </div>
          {#if selectedLoanResult?.bankSnapshotDeviation}
            <div class="p-3 rounded-md" style="background-color: var(--color-zinsen-soft);">
              <div class="font-semibold" style="color: var(--color-zinsen);">Abweichung zum Bankauszug</div>
              <div class="mt-1 tabular-nums">
                Modelliert: {formatEur(selectedLoanResult.bankSnapshotDeviation.modeledBalance)}<br />
                Bank ({formatDateDe(selectedLoanResult.bankSnapshotDeviation.date)}): {formatEur(selectedLoanResult.bankSnapshotDeviation.bankBalance)}<br />
                Differenz: <strong>{formatEur(selectedLoanResult.bankSnapshotDeviation.difference)}</strong>
              </div>
            </div>
          {:else}
            <p class="pt-2" style="border-top: 1px solid var(--color-line); color: var(--color-muted);">
              Ein Bankauszug mit Stichtag ersetzt ab diesem Datum die errechnete Restschuld.
            </p>
          {/if}
        </div>
      </div>
    </div>
  {:else if subTab === 'schedule' && selectedLoan}
    <div class="fs-card p-5 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold">Tilgungsplan: {selectedLoan.name}</h2>
          <p class="text-xs" style="color: var(--color-muted);">
            {selectedLoanResult?.periods.length ?? 0} Zahlungsperioden · Gesamtzinsen: {formatEur(selectedLoanResult?.totalInterest ?? 0)}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="fs-btn-secondary text-xs"
            onclick={() => (groupByYear = !groupByYear)}
          >
            {groupByYear ? 'Monatsansicht zeigen' : 'Jahresansicht zeigen'}
          </button>
          <button type="button" class="fs-btn-primary text-xs" onclick={downloadCsv}>
            CSV herunterladen
          </button>
        </div>
      </div>

      {#if scheduleRows.length === 0}
        <p class="text-sm" style="color: var(--color-muted);">
          Für dieses Darlehen liegt kein einzelner Tilgungsplan vor (z. B. bereits historisch getilgt).
        </p>
      {:else}
        <div class="overflow-x-auto max-h-[460px]">
          <table class="w-full text-xs text-left border-collapse tabular-nums">
            <thead class="sticky top-0" style="background-color: var(--color-card);">
              <tr style="border-bottom: 1px solid var(--color-line); color: var(--color-muted);">
                {#each Object.keys(scheduleRows[0] ?? {}) as col}
                  <th class="py-2 px-2 whitespace-nowrap">{col}</th>
                {/each}
              </tr>
            </thead>
            <tbody>
              {#each scheduleRows as row}
                <tr style="border-bottom: 1px solid var(--color-line);">
                  {#each Object.entries(row) as [key, val]}
                    <td class="py-1.5 px-2 whitespace-nowrap">
                      {#if typeof val === 'number' && !key.includes('%')}
                        {formatEur(val, groupByYear ? 0 : 2)}
                      {:else}
                        {val}
                      {/if}
                    </td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  {:else if subTab === 'events' && selectedLoan}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div class="lg:col-span-7 fs-card p-5 space-y-3">
        <h2 class="text-base font-semibold">Chronologische Ereignisse ({selectedLoan.name})</h2>
        {#if selectedLoan.events.length === 0}
          <p class="text-sm" style="color: var(--color-muted);">Noch keine Ereignisse erfasst.</p>
        {:else}
          <ul class="space-y-2">
            {#each selectedLoan.events as ev}
              <li
                class="flex items-center justify-between gap-3 p-3 rounded-md text-xs"
                style="background-color: var(--color-card-subtle); border: 1px solid var(--color-line);"
              >
                <div>
                  <div class="font-semibold">
                    {formatDateDe(ev.date)} — {ev.label || EVENT_TYPE_LABELS[ev.type]}
                  </div>
                  <div class="mt-0.5 tabular-nums" style="color: var(--color-muted);">
                    {#if ev.newNominalRate !== undefined}Zins: {formatPercent(ev.newNominalRate)} · {/if}
                    {#if ev.newMonthlyPayment !== undefined}Rate: {formatEur(ev.newMonthlyPayment)} · {/if}
                    {#if ev.amount !== undefined}Betrag: {formatEur(ev.amount)} · {/if}
                    Status: {ev.status}
                  </div>
                </div>
                <button
                  type="button"
                  class="text-xs underline cursor-pointer"
                  style="color: var(--color-danger);"
                  onclick={() => removeEvent(ev.id)}
                >
                  Löschen
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <form class="lg:col-span-5 fs-card p-5 space-y-3" onsubmit={addEventToSelectedLoan}>
        <h2 class="text-base font-semibold">Ereignis hinzufügen</h2>
        <div>
          <label for="ev-type" class="block text-xs font-semibold mb-1">Ereignistyp</label>
          <select id="ev-type" class="fs-input" bind:value={newEventType}>
            {#each Object.entries(EVENT_TYPE_LABELS) as [k, label]}
              <option value={k}>{label}</option>
            {/each}
          </select>
        </div>
        <div>
          <label for="ev-date" class="block text-xs font-semibold mb-1">Datum</label>
          <input id="ev-date" type="date" class="fs-input" bind:value={newEventDate} required />
        </div>
        <div>
          <label for="ev-status" class="block text-xs font-semibold mb-1">Status</label>
          <select id="ev-status" class="fs-input" bind:value={newEventStatus}>
            <option value="confirmed">Bestätigt</option>
            <option value="planned">Geplant</option>
            <option value="simulated">Simuliert</option>
          </select>
        </div>
        {#if newEventType === 'special_repayment' || newEventType === 'partial_redemption'}
          <div>
            <label for="ev-amount" class="block text-xs font-semibold mb-1">Betrag (€)</label>
            <input id="ev-amount" type="number" min="0" step="100" class="fs-input" bind:value={newEventAmount} />
          </div>
        {/if}
        {#if newEventType === 'interest_change' || newEventType === 'prolongation' || newEventType === 'refinancing'}
          <div>
            <label for="ev-rate" class="block text-xs font-semibold mb-1">Neuer Sollzins (%)</label>
            <input id="ev-rate" type="number" min="0" max="20" step="0.05" class="fs-input" bind:value={newEventRatePct} />
          </div>
        {/if}
        {#if newEventType === 'rate_change' || newEventType === 'prolongation' || newEventType === 'refinancing'}
          <div>
            <label for="ev-pay" class="block text-xs font-semibold mb-1">Neue Monatsrate (€, 0 = unverändert)</label>
            <input id="ev-pay" type="number" min="0" step="10" class="fs-input" bind:value={newEventPayment} />
          </div>
        {/if}
        <button type="submit" class="fs-btn-primary w-full">Ereignis speichern</button>
      </form>
    </div>
  {/if}
</section>
