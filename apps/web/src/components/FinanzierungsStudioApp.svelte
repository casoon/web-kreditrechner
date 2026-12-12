<script lang="ts">
import { onMount } from 'svelte';
import {
  createDemoProject,
  createDemoProjects,
  DEMO_DATA_VERSION,
  refreshDemoProjects,
} from '../lib/credit/demo.ts';
import { serializeExportBundle } from '../lib/credit/export.ts';
import { calculateProjectSchedule, getStichtagSnapshot } from '../lib/credit/schedule.ts';
import {
  type EngineSettings,
  EngineSettingsSchema,
  type FinancingProject,
} from '../lib/credit/types.ts';
import {
  clearAllLocalData,
  loadAllProjects,
  loadDemoVersion,
  loadSettings,
  loadUiState,
  saveDemoVersion,
  saveProject,
  saveSettings,
  saveUiState,
} from '../lib/storage/db.ts';
import { type LocalFileHandleLike, writeToLinkedFile } from '../lib/storage/file-sync.ts';
import AcquisitionView from './views/AcquisitionView.svelte';
import DataSettingsView from './views/DataSettingsView.svelte';
import GoalLiquidityView from './views/GoalLiquidityView.svelte';
import LoansView from './views/LoansView.svelte';
import OverviewView from './views/OverviewView.svelte';
import RefinancingView from './views/RefinancingView.svelte';
import ScenariosRiskView from './views/ScenariosRiskView.svelte';
import WhatIfView from './views/WhatIfView.svelte';

type NavTab =
  | 'overview'
  | 'loans'
  | 'refinancing'
  | 'whatif'
  | 'scenarios'
  | 'acquisition'
  | 'goals'
  | 'data'
  | 'settings';

const VALID_TABS = new Set<NavTab>([
  'overview',
  'loans',
  'refinancing',
  'whatif',
  'scenarios',
  'acquisition',
  'goals',
  'data',
  'settings',
]);

const NAV_ITEMS: Array<{ id: NavTab; label: string; group: 'project' | 'data' }> = [
  { id: 'overview', label: 'Übersicht', group: 'project' },
  { id: 'loans', label: 'Darlehen', group: 'project' },
  { id: 'refinancing', label: 'Anschlussfinanzierung', group: 'project' },
  { id: 'whatif', label: 'Was wäre wenn', group: 'project' },
  { id: 'scenarios', label: 'Szenarien', group: 'project' },
  { id: 'acquisition', label: 'Kauf oder Leasing', group: 'project' },
  { id: 'goals', label: 'Zielplanung', group: 'project' },
  { id: 'data', label: 'Import / Export', group: 'data' },
  { id: 'settings', label: 'Einstellungen', group: 'data' },
];

let projects = $state<FinancingProject[]>(createDemoProjects());
let activeProjectId = $state<string>('demo-eigenheim');
let activeTab = $state<NavTab>('overview');
let stichtag = $state<string>('2026-12-02');
let settings = $state<EngineSettings>(EngineSettingsSchema.parse({}));
let mobileNavOpen = $state(false);
let storageStatus = $state('Lokal gespeichert');
let hydrated = $state(false);
let linkedFileHandle = $state<LocalFileHandleLike | null>(null);
let lastFileSyncAt = $state<string | null>(null);

const activeProject = $derived(
  projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? createDemoProject()
);

const schedule = $derived(calculateProjectSchedule(activeProject, settings));
const snapshot = $derived(getStichtagSnapshot(activeProject, schedule, stichtag));

const activeTabLabel = $derived(NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Übersicht');

function applyTheme(theme: EngineSettings['theme']) {
  if (typeof document === 'undefined') return;
  const resolved =
    theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme;
  document.documentElement.setAttribute('data-theme', resolved);
  try {
    localStorage.setItem('fs-theme', theme);
  } catch {
    // ignore storage quota / private mode errors
  }
}

function persistUiStateNow() {
  if (!hydrated) return;
  saveUiState({ activeProjectId, activeTab, stichtag }).catch(() => {});
}

onMount(async () => {
  const [loadedProjects, storedSettings, storedUi, storedDemoVersion] = await Promise.all([
    loadAllProjects(),
    loadSettings(),
    loadUiState(),
    loadDemoVersion(),
  ]);
  if (storedSettings) {
    settings = storedSettings;
    applyTheme(storedSettings.theme);
  } else {
    let fallbackTheme: EngineSettings['theme'] = 'light';
    try {
      const t = localStorage.getItem('fs-theme');
      if (t === 'dark' || t === 'light' || t === 'system') fallbackTheme = t;
    } catch {
      // ignore
    }
    settings = EngineSettingsSchema.parse({ theme: fallbackTheme });
    applyTheme(settings.theme);
  }

  // Outdated demo copies from earlier visits are replaced; user projects stay as they are.
  let storedProjects = loadedProjects;
  if (loadedProjects.length > 0 && storedDemoVersion !== DEMO_DATA_VERSION) {
    const refreshed = refreshDemoProjects(loadedProjects, storedDemoVersion);
    storedProjects = refreshed.projects;
    for (const demo of refreshed.replaced) await saveProject(demo).catch(() => {});
  }
  saveDemoVersion(DEMO_DATA_VERSION).catch(() => {});

  if (storedProjects.length > 0) {
    projects = storedProjects;
    const savedProjectExists =
      storedUi.activeProjectId && storedProjects.some((p) => p.id === storedUi.activeProjectId);
    activeProjectId = savedProjectExists
      ? (storedUi.activeProjectId as string)
      : (storedProjects[0]?.id ?? activeProjectId);
  } else {
    const demos = createDemoProjects();
    projects = demos;
    activeProjectId = demos[0]?.id ?? activeProjectId;
    for (const demo of demos) await saveProject(demo).catch(() => {});
  }

  if (storedUi.activeTab && VALID_TABS.has(storedUi.activeTab as NavTab)) {
    activeTab = storedUi.activeTab as NavTab;
  }
  if (storedUi.stichtag && /^\d{4}-\d{2}-\d{2}$/.test(storedUi.stichtag)) {
    stichtag = storedUi.stichtag;
  }

  hydrated = true;
});

async function handleUpdateProject(next: FinancingProject) {
  projects = projects.map((p) => (p.id === next.id ? next : p));
  storageStatus = 'Wird gespeichert …';
  try {
    await saveProject(next);
    storageStatus = 'Lokal gespeichert';
  } catch {
    storageStatus = 'Nur im Arbeitsspeicher';
  }
}

async function handleQuickSaveLinkedFile() {
  if (!linkedFileHandle) return;
  try {
    const plain = serializeExportBundle(projects, settings);
    await writeToLinkedFile(linkedFileHandle, plain);
    lastFileSyncAt = new Date().toLocaleTimeString('de-DE', {
      hour: '2-digit',
      minute: '2-digit',
    });
    storageStatus = `Datei gespeichert (${lastFileSyncAt})`;
  } catch {
    storageStatus = 'Dateischreiben fehlgeschlagen';
  }
}

async function handleCreateNewProject() {
  const now = new Date().toISOString();
  const id = `project-${Date.now()}`;
  const fresh: FinancingProject = {
    id,
    name: `Finanzierung ${projects.length + 1}`,
    category: 'real_estate',
    description: '',
    loans: [
      {
        id: `loan-${Date.now()}`,
        name: 'Hauptdarlehen',
        lender: '',
        type: 'annuity',
        status: 'active',
        historicalScheduleMode: 'full',
        principal: 200000,
        firstPaymentDate: '2026-01-31',
        nominalRate: 0.035,
        monthlyPayment: 950,
        fixedRateEndDate: '2036-01-31',
        paymentInterval: 'monthly',
        gracePeriodMonths: 0,
        payInterestDuringGrace: true,
        oneTimeFee: 0,
        recurringFee: 0,
        specialRepaymentRight: { enabled: true, maxAnnualPercent: 0.05 },
        allowRepaymentRateChange: false,
        allowNegativeAmortization: false,
        events: [],
        provenance: {},
      },
    ],
    liquidity: {
      availableLiquidity: 10000,
      monthlySavings: 300,
      oneTimeIncomes: [],
      savingsInterestRate: 0.025,
      investmentReturnRate: 0.055,
      capitalGainsTaxRate: 0.26375,
      taxAllowanceAnnual: 1000,
      minimumReserve: 10000,
      inflationRate: 0.02,
      loanInterestTaxDeductible: false,
      marginalIncomeTaxRate: 0.35,
    },
    scenarios: [],
    createdAt: now,
    updatedAt: now,
  };
  projects = [...projects, fresh];
  activeProjectId = id;
  activeTab = 'loans';
  persistUiStateNow();
  await saveProject(fresh).catch(() => {});
}

async function handleUpdateSettings(next: EngineSettings) {
  settings = next;
  applyTheme(next.theme);
  await saveSettings(next).catch(() => {});
}

async function handleImportProjects(imported: FinancingProject[]) {
  if (imported.length === 0) return;
  const merged = new Map(projects.map((p) => [p.id, p]));
  for (const p of imported) {
    merged.set(p.id, p);
    await saveProject(p).catch(() => {});
  }
  projects = [...merged.values()];
  activeProjectId = imported[0]?.id ?? activeProjectId;
  persistUiStateNow();
}

async function handleResetDemo() {
  const demos = createDemoProjects();
  const demoIds = new Set(demos.map((d) => d.id));
  const others = projects.filter((p) => !demoIds.has(p.id));
  projects = [...demos, ...others];
  activeProjectId = demos[0]?.id ?? activeProjectId;
  persistUiStateNow();
  for (const demo of demos) await saveProject(demo).catch(() => {});
}

async function handleClearAll() {
  await clearAllLocalData().catch(() => {});
  const demos = createDemoProjects();
  projects = demos;
  activeProjectId = demos[0]?.id ?? activeProjectId;
  activeTab = 'overview';
  stichtag = '2026-12-02';
  linkedFileHandle = null;
  lastFileSyncAt = null;
  settings = EngineSettingsSchema.parse({});
  applyTheme(settings.theme);
}

function handleProjectSelect(id: string) {
  activeProjectId = id;
  persistUiStateNow();
}

function handleStichtagChange(iso: string) {
  stichtag = iso;
  persistUiStateNow();
}

function navigateTo(tab: string) {
  activeTab = tab as NavTab;
  mobileNavOpen = false;
  persistUiStateNow();
}
</script>

<div class="min-h-screen flex flex-col lg:flex-row">
  <!-- Mobile top bar; the banner landmark is the area bar, which shows at every width -->
  <div
    class="lg:hidden flex items-center justify-between px-4 py-3 text-white"
    style="background-color: var(--color-nav);"
  >
    <div>
      <div class="font-bold tracking-tight text-base">Kreditrechner</div>
      <div class="text-[10px] uppercase tracking-wider" style="color: var(--color-nav-muted);">
        Private Finanzplanung
      </div>
    </div>
    <button
      type="button"
      class="px-3 py-1.5 rounded text-xs font-semibold border cursor-pointer"
      style="border-color: var(--color-nav-active); color: var(--color-nav-text);"
      aria-expanded={mobileNavOpen}
      onclick={() => (mobileNavOpen = !mobileNavOpen)}
    >
      {mobileNavOpen ? 'Schließen' : 'Menü'}
    </button>
  </div>

  <!-- Sidebar (PDF Dunkelpetrol #183d3b) -->
  <nav
    class="{mobileNavOpen ? 'flex' : 'hidden'} lg:flex flex-col justify-between w-full lg:w-64 shrink-0 p-5"
    style="background-color: var(--color-nav); color: var(--color-nav-text);"
    aria-label="Hauptnavigation"
  >
    <div class="space-y-6">
      <div class="hidden lg:block">
        <div class="font-bold tracking-tight text-xl">Kreditrechner</div>
        <div class="text-[10px] uppercase tracking-widest mt-0.5" style="color: var(--color-nav-muted);">
          Private Finanzplanung
        </div>
      </div>

      <!-- Project Switcher -->
      <div class="space-y-2">
        <div class="text-[11px] font-semibold uppercase tracking-wider" style="color: var(--color-nav-muted);">
          Projekt
        </div>
        <select
          aria-label="Finanzierungsprojekt auswählen"
          class="w-full rounded-md px-3 py-2 text-sm font-semibold border-0 cursor-pointer"
          style="background-color: var(--color-nav-active); color: var(--color-nav-text);"
          value={activeProject.id}
          onchange={(e) => handleProjectSelect((e.currentTarget as HTMLSelectElement).value)}
        >
          {#each projects as p}
            <option value={p.id}>{p.name}</option>
          {/each}
        </select>
        <button
          type="button"
          class="text-xs underline cursor-pointer"
          style="color: var(--color-nav-muted);"
          onclick={handleCreateNewProject}
        >
          + Neues Projekt anlegen
        </button>
      </div>

      <!-- Project Navigation -->
      <div class="space-y-1" role="group" aria-label="Projektbereiche">
        {#each NAV_ITEMS.filter((i) => i.group === 'project') as item}
          <button
            type="button"
            class="w-full text-left px-3 py-2 rounded-md text-sm font-medium transition-colors cursor-pointer"
            style={activeTab === item.id
              ? 'background-color: var(--color-nav-active); color: #ffffff;'
              : 'color: var(--color-nav-muted);'}
            aria-current={activeTab === item.id ? 'page' : undefined}
            onclick={() => navigateTo(item.id)}
          >
            {item.label}
          </button>
        {/each}
      </div>

      <!-- Data Navigation -->
      <div class="space-y-1 pt-2">
        <div class="text-[11px] font-semibold uppercase tracking-wider mb-1.5" style="color: var(--color-nav-muted);">
          Daten
        </div>
        {#each NAV_ITEMS.filter((i) => i.group === 'data') as item}
          <button
            type="button"
            class="w-full text-left px-3 py-2 rounded-md text-sm font-medium transition-colors cursor-pointer"
            style={activeTab === item.id
              ? 'background-color: var(--color-nav-active); color: #ffffff;'
              : 'color: var(--color-nav-muted);'}
            aria-current={activeTab === item.id ? 'page' : undefined}
            onclick={() => navigateTo(item.id)}
          >
            {item.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="pt-6 mt-6 space-y-2 text-xs" style="border-top: 1px solid var(--color-nav-active); color: var(--color-nav-muted);">
      {#if linkedFileHandle}
        <button
          type="button"
          class="w-full px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer text-left"
          style="background-color: var(--color-nav-active); color: #ffffff;"
          onclick={handleQuickSaveLinkedFile}
        >
          In „{linkedFileHandle.name}“ speichern
        </button>
      {/if}
      <div class="flex items-center justify-between">
        <span>{storageStatus}</span>
        <button
          type="button"
          class="underline cursor-pointer"
          onclick={() => handleUpdateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })}
        >
          {settings.theme === 'dark' ? 'Hell' : 'Dunkel'}
        </button>
      </div>
      <div class="flex gap-3 pt-1">
        <a href="/rechenweg/" class="hover:underline" style="color: var(--color-nav-muted);">Rechenweg</a>
        <a href="/ueber/" class="hover:underline" style="color: var(--color-nav-muted);">Über & Datenschutz</a>
      </div>
    </div>
  </nav>

  <!-- Main Workspace -->
  <div class="flex-1 flex flex-col min-w-0">
    <!-- Top Breadcrumb Bar (PDF) -->
    <header
      aria-label="Aktueller Bereich"
      class="flex flex-wrap items-center justify-between gap-2 px-6 py-3.5 text-sm"
      style="background-color: var(--color-card); border-bottom: 1px solid var(--color-line);"
    >
      <div class="flex items-center gap-2">
        <span style="color: var(--color-muted);">{activeProject.name}</span>
        <span aria-hidden="true" style="color: var(--color-line);">/</span>
        <span class="font-semibold">{activeTabLabel}</span>
      </div>
      <span class="fs-badge fs-badge-confirmed">Modellrechnung • EUR</span>
    </header>

    <main id="main-content" class="flex-1 p-5 lg:p-7 max-w-6xl w-full mx-auto">
      {#if activeTab === 'overview'}
        <OverviewView
          project={activeProject}
          {schedule}
          {snapshot}
          {stichtag}
          onStichtagChange={handleStichtagChange}
          onNavigate={navigateTo}
        />
      {:else if activeTab === 'loans'}
        <LoansView
          project={activeProject}
          {schedule}
          {snapshot}
          onUpdateProject={handleUpdateProject}
        />
      {:else if activeTab === 'refinancing'}
        <RefinancingView
          project={activeProject}
          {schedule}
          onUpdateProject={handleUpdateProject}
        />
      {:else if activeTab === 'whatif'}
        <WhatIfView
          project={activeProject}
          {schedule}
          {stichtag}
          {settings}
          onUpdateProject={handleUpdateProject}
          onNavigate={navigateTo}
        />
      {:else if activeTab === 'scenarios'}
        <ScenariosRiskView
          project={activeProject}
          {schedule}
          {snapshot}
          {stichtag}
          {settings}
          onUpdateProject={handleUpdateProject}
        />
      {:else if activeTab === 'acquisition'}
        <AcquisitionView
          project={activeProject}
          {settings}
          onUpdateProject={handleUpdateProject}
        />
      {:else if activeTab === 'goals'}
        <GoalLiquidityView
          project={activeProject}
          {schedule}
          {snapshot}
          {stichtag}
          onUpdateProject={handleUpdateProject}
        />
      {:else if activeTab === 'data'}
        <DataSettingsView
          mode="data"
          {projects}
          {activeProject}
          {schedule}
          {settings}
          {stichtag}
          {linkedFileHandle}
          {lastFileSyncAt}
          onLinkedFileChange={(handle, ts) => {
            linkedFileHandle = handle;
            lastFileSyncAt = ts ?? null;
          }}
          onImportProjects={handleImportProjects}
          onUpdateSettings={handleUpdateSettings}
          onResetDemo={handleResetDemo}
          onClearAll={handleClearAll}
        />
      {:else if activeTab === 'settings'}
        <DataSettingsView
          mode="settings"
          {projects}
          {activeProject}
          {schedule}
          {settings}
          {stichtag}
          {linkedFileHandle}
          {lastFileSyncAt}
          onLinkedFileChange={(handle, ts) => {
            linkedFileHandle = handle;
            lastFileSyncAt = ts ?? null;
          }}
          onImportProjects={handleImportProjects}
          onUpdateSettings={handleUpdateSettings}
          onResetDemo={handleResetDemo}
          onClearAll={handleClearAll}
        />
      {/if}
    </main>

    <footer
      class="px-6 py-3 text-xs flex flex-wrap items-center justify-between gap-2"
      style="border-top: 1px solid var(--color-line); color: var(--color-muted);"
    >
      <span>
        Der Kreditrechner ist ein lokaler Finanzplanungssimulator — keine verbindliche Bankabrechnung oder Finanzberatung.
      </span>
      <span>Zukünftige Zinssätze sind Szenarioannahmen, keine Prognosen.</span>
      <span class="flex flex-wrap gap-x-4 gap-y-1">
        <a href="https://solarrechner.casoon.de/" class="underline">Solarrechner für Photovoltaik und Speicher</a>
        <span>Ein Projekt von <a href="https://www.casoon.de/" class="underline">CASOON</a>, Webentwicklung aus Rostock</span>
        <a href="https://www.casoon.de/impressum/" class="underline">Impressum</a>
      </span>
    </footer>
  </div>
</div>
