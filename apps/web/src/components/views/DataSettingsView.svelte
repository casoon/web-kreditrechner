<script lang="ts">
import { onMount } from 'svelte';
import {
  decryptExportJson,
  encryptExportJson,
  exportScheduleToCsv,
  parseImportBundle,
  serializeExportBundle,
} from '../../lib/credit/export.ts';
import { evaluateScenarios } from '../../lib/credit/scenario.ts';
import { getStichtagSnapshot } from '../../lib/credit/schedule.ts';
import type {
  EngineSettings,
  FinancingProject,
  ProjectScheduleResult,
} from '../../lib/credit/types.ts';
import {
  getStoragePersistenceInfo,
  requestPersistentStorage,
  type StoragePersistenceInfo,
} from '../../lib/storage/db.ts';
import {
  isFileSystemAccessSupported,
  type LocalFileHandleLike,
  openExistingLinkedFile,
  pickNewLinkedFile,
  writeToLinkedFile,
} from '../../lib/storage/file-sync.ts';

let {
  mode,
  projects,
  activeProject,
  schedule,
  settings,
  stichtag,
  linkedFileHandle,
  lastFileSyncAt,
  onLinkedFileChange,
  onImportProjects,
  onUpdateSettings,
  onResetDemo,
  onClearAll,
}: {
  mode: 'data' | 'settings';
  projects: FinancingProject[];
  activeProject: FinancingProject;
  schedule: ProjectScheduleResult;
  settings: EngineSettings;
  stichtag: string;
  linkedFileHandle: LocalFileHandleLike | null;
  lastFileSyncAt: string | null;
  onLinkedFileChange: (handle: LocalFileHandleLike | null, syncTimestamp?: string | null) => void;
  onImportProjects: (imported: FinancingProject[]) => void;
  onUpdateSettings: (next: EngineSettings) => void;
  onResetDemo: () => void;
  onClearAll: () => void;
} = $props();

let encryptPassword = $state('');
let decryptPassword = $state('');
let statusMessage = $state('');
let errorMessage = $state('');
let persistenceInfo = $state<StoragePersistenceInfo>({ supported: false, persisted: false });
let persistenceRequested = $state(false);
let fsSupported = $state(false);
let pdfBusy = $state(false);

onMount(async () => {
  fsSupported = isFileSystemAccessSupported();
  persistenceInfo = await getStoragePersistenceInfo();
});

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function handleExportJson(encrypted: boolean) {
  errorMessage = '';
  statusMessage = '';
  try {
    const plain = serializeExportBundle(projects, settings);
    if (encrypted) {
      if (encryptPassword.length < 6) {
        errorMessage =
          'Bitte mindestens 6 Zeichen als Passwort für den verschlüsselten Export angeben.';
        return;
      }
      const enc = await encryptExportJson(plain, encryptPassword);
      triggerDownload(enc, 'finanzierungsstudio-backup.enc.json', 'application/json');
      statusMessage = 'Verschlüsseltes Backup (AES-256-GCM) heruntergeladen.';
    } else {
      triggerDownload(plain, 'finanzierungsstudio-backup.json', 'application/json');
      statusMessage = 'Vollständiger JSON-Export heruntergeladen.';
    }
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Export fehlgeschlagen.';
  }
}

async function handleFileImport(e: Event) {
  errorMessage = '';
  statusMessage = '';
  const input = e.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  try {
    let text = await file.text();
    if (text.includes('"web-kreditrechner-encrypted-v1"')) {
      if (!decryptPassword) {
        errorMessage = 'Diese Datei ist verschlüsselt. Bitte zuerst das Passwort eingeben.';
        return;
      }
      text = await decryptExportJson(text, decryptPassword);
    }
    const bundle = parseImportBundle(text);
    onImportProjects(bundle.projects);
    if (bundle.settings) onUpdateSettings(bundle.settings);
    statusMessage = `${bundle.projects.length} Projekt(e) erfolgreich importiert.`;
  } catch (err) {
    errorMessage =
      err instanceof Error
        ? err.message
        : 'Import fehlgeschlagen (ungültige Datei oder falsches Passwort).';
  } finally {
    input.value = '';
  }
}

async function handleLinkNewFile() {
  errorMessage = '';
  statusMessage = '';
  try {
    const plain = serializeExportBundle(projects, settings);
    const handle = await pickNewLinkedFile(plain);
    if (!handle) return;
    const now = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    onLinkedFileChange(handle, now);
    statusMessage = `Lokale Datei „${handle.name}“ erstellt und direkt gespeichert.`;
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Datei konnte nicht verknüpft werden.';
  }
}

async function handleOpenLinkedFile() {
  errorMessage = '';
  statusMessage = '';
  try {
    const opened = await openExistingLinkedFile();
    if (!opened) return;
    let text = opened.content;
    if (text.includes('"web-kreditrechner-encrypted-v1"')) {
      if (!decryptPassword) {
        errorMessage =
          'Die ausgewählte Datei ist verschlüsselt. Bitte zuerst das Entschlüsselungs-Passwort eintragen.';
        return;
      }
      text = await decryptExportJson(text, decryptPassword);
    }
    const bundle = parseImportBundle(text);
    onImportProjects(bundle.projects);
    if (bundle.settings) onUpdateSettings(bundle.settings);
    const now = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    onLinkedFileChange(opened.handle, now);
    statusMessage = `Datei „${opened.handle.name}“ geladen und verknüpft (${bundle.projects.length} Projekt(e)).`;
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Datei konnte nicht geöffnet werden.';
  }
}

async function handleSaveToLinkedFile() {
  if (!linkedFileHandle) return;
  errorMessage = '';
  statusMessage = '';
  try {
    const plain = serializeExportBundle(projects, settings);
    await writeToLinkedFile(linkedFileHandle, plain);
    const now = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    onLinkedFileChange(linkedFileHandle, now);
    statusMessage = `Änderungen direkt in „${linkedFileHandle.name}“ gespeichert.`;
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Speichern in Datei fehlgeschlagen.';
  }
}

function handleUnlinkFile() {
  onLinkedFileChange(null, null);
  statusMessage = 'Dateiverknüpfung getrennt (IndexedDB bleibt unverändert).';
}

function handleExportAllCsv() {
  const allPeriods = Object.values(schedule.loanResults).flatMap((r) => r.periods);
  allPeriods.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const csv = exportScheduleToCsv(allPeriods);
  triggerDownload(csv, `tilgungsplan-${activeProject.id}.csv`, 'text/csv;charset=utf-8');
  statusMessage = 'Gesamttilgungsplan als CSV exportiert.';
}

function handlePrintReport() {
  window.print();
}

async function handleDownloadPdf() {
  errorMessage = '';
  statusMessage = '';
  pdfBusy = true;
  try {
    const { renderReport } = await import('../../lib/credit/report.ts');
    const project = $state.snapshot(activeProject) as FinancingProject;
    const bytes = await renderReport({
      project,
      schedule,
      snapshot: getStichtagSnapshot(project, schedule, stichtag),
      stichtag,
      scenarios: evaluateScenarios(project, stichtag, settings),
      created: new Date().toLocaleString('de-DE', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    });
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `finanzierungsbericht-${activeProject.id}-${stichtag}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
    statusMessage = 'Bericht als PDF erstellt (lokal im Browser).';
  } catch {
    errorMessage =
      'Das PDF konnte nicht erstellt werden. Bitte erneut versuchen oder die Druckfunktion nutzen.';
  } finally {
    pdfBusy = false;
  }
}

function updateTheme(theme: EngineSettings['theme']) {
  onUpdateSettings({ ...settings, theme });
}

async function handleRequestPersistentStorage() {
  persistenceInfo = await requestPersistentStorage();
  persistenceRequested = true;
}
</script>

{#if mode === 'data'}
  <section class="space-y-5" aria-labelledby="data-heading">
    <div>
      <h1 id="data-heading" class="text-2xl font-bold tracking-tight">Import, Export & Berichte</h1>
      <p class="text-sm mt-0.5" style="color: var(--color-muted);">
        Alle Finanzdaten liegen ausschließlich lokal in deinem Browser. Sichere sie als JSON-Backup oder verknüpfe eine lokale Datei.
      </p>
    </div>

    {#if statusMessage}
      <div class="p-3 rounded-md text-sm font-medium" style="background-color: var(--color-tilgung-soft); color: #065f54;">
        {statusMessage}
      </div>
    {/if}
    {#if errorMessage}
      <div class="p-3 rounded-md text-sm font-medium" style="background-color: var(--color-danger-soft); color: var(--color-danger);">
        {errorMessage}
      </div>
    {/if}

    <!-- Direct Local File Sync (File System Access API) -->
    <div class="fs-card p-5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-base font-semibold">Direktes Speichern in lokale Datei</h2>
          <p class="text-xs mt-0.5" style="color: var(--color-muted);">
            Verknüpfe eine lokale JSON-Datei (z. B. in iCloud, Nextcloud oder auf der Festplatte), um Änderungen direkt zurückzuschreiben.
          </p>
        </div>
        {#if linkedFileHandle}
          <span class="fs-badge fs-badge-confirmed">Verbunden: {linkedFileHandle.name}</span>
        {/if}
      </div>

      {#if fsSupported}
        <div class="flex flex-wrap items-center gap-2.5 pt-1">
          {#if linkedFileHandle}
            <button type="button" class="fs-btn-primary" onclick={handleSaveToLinkedFile}>
              Jetzt in „{linkedFileHandle.name}“ speichern
            </button>
            <button type="button" class="fs-btn-secondary" onclick={handleUnlinkFile}>
              Verknüpfung trennen
            </button>
            {#if lastFileSyncAt}
              <span class="text-xs tabular-nums" style="color: var(--color-muted);">
                Zuletzt geschrieben: {lastFileSyncAt} Uhr
              </span>
            {/if}
          {:else}
            <button type="button" class="fs-btn-primary" onclick={handleLinkNewFile}>
              Neue lokale Datei anlegen & verknüpfen
            </button>
            <button type="button" class="fs-btn-secondary" onclick={handleOpenLinkedFile}>
              Bestehende JSON-Datei öffnen & verknüpfen
            </button>
          {/if}
        </div>
      {:else}
        <p class="text-xs" style="color: var(--color-muted);">
          Direktes Dateischreiben (File System Access API) wird von diesem Browser nicht unterstützt (z. B. Safari/Firefox). Nutze stattdessen den regulären JSON-Export und -Import unten.
        </p>
      {/if}
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="fs-card p-5 space-y-4">
        <h2 class="text-base font-semibold">Exportieren</h2>
        <div class="space-y-2.5">
          <button type="button" class="fs-btn-primary w-full" onclick={() => handleExportJson(false)}>
            Vollständiges JSON-Backup herunterladen
          </button>
          <button type="button" class="fs-btn-secondary w-full" onclick={handleExportAllCsv}>
            Tilgungspläne als CSV exportieren
          </button>
          <button
            type="button"
            class="fs-btn-secondary w-full"
            disabled={pdfBusy}
            aria-busy={pdfBusy}
            onclick={handleDownloadPdf}
          >
            {pdfBusy ? 'PDF wird erstellt …' : 'Bericht als PDF herunterladen'}
          </button>
          <button type="button" class="fs-btn-secondary w-full" onclick={handlePrintReport}>
            Übersicht drucken
          </button>
        </div>

        <div class="pt-3 space-y-2" style="border-top: 1px solid var(--color-line);">
          <label for="enc-pw" class="block text-xs font-semibold">Optional: Verschlüsselter Export (AES-256-GCM)</label>
          <input
            id="enc-pw"
            type="password"
            placeholder="Passwort (mind. 6 Zeichen)"
            class="fs-input text-sm"
            bind:value={encryptPassword}
          />
          <button type="button" class="fs-btn-secondary w-full" onclick={() => handleExportJson(true)}>
            Verschlüsseltes Backup herunterladen
          </button>
        </div>
      </div>

      <div class="fs-card p-5 space-y-4">
        <h2 class="text-base font-semibold">Importieren</h2>
        <p class="text-xs" style="color: var(--color-muted);">
          Lade eine zuvor exportierte JSON-Datei (unverschlüsselt oder verschlüsselt). Alle Einträge werden vor dem Übernehmen per Schema geprüft.
        </p>
        <div>
          <label for="dec-pw" class="block text-xs font-semibold mb-1">Passwort (nur bei verschlüsselter Datei)</label>
          <input
            id="dec-pw"
            type="password"
            placeholder="Optionales Entschlüsselungs-Passwort"
            class="fs-input text-sm"
            bind:value={decryptPassword}
          />
        </div>
        <div>
          <label for="import-file" class="block text-xs font-semibold mb-1">JSON-Backup auswählen</label>
          <input
            id="import-file"
            type="file"
            accept=".json,application/json"
            class="fs-input text-xs"
            onchange={handleFileImport}
          />
        </div>
      </div>
    </div>
  </section>
{:else}
  <section class="space-y-5" aria-labelledby="settings-heading">
    <div>
      <h1 id="settings-heading" class="text-2xl font-bold tracking-tight">Einstellungen & Datenschutz</h1>
      <p class="text-sm mt-0.5" style="color: var(--color-muted);">
        Darstellung, mathematische Konventionen und lokale Datenhaltung.
      </p>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="fs-card p-5 space-y-4">
        <h2 class="text-base font-semibold">Darstellung & Rechenkonventionen</h2>

        <div>
          <span class="block text-xs font-semibold mb-1.5">Farbschema</span>
          <div class="flex gap-2">
            {#each [
              { id: 'light', label: 'Hell' },
              { id: 'dark', label: 'Dunkel' },
              { id: 'system', label: 'System' },
            ] as opt}
              <button
                type="button"
                class="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer"
                style={settings.theme === opt.id
                  ? 'background-color: var(--color-tilgung); color: #fff; border-color: var(--color-tilgung);'
                  : 'border-color: var(--color-line); color: var(--color-ink);'}
                onclick={() => updateTheme(opt.id as EngineSettings['theme'])}
              >
                {opt.label}
              </button>
            {/each}
          </div>
        </div>

        <div>
          <label for="set-conv" class="block text-xs font-semibold mb-1">Zinsberechnungskonvention</label>
          <select
            id="set-conv"
            class="fs-input"
            value={settings.interestConvention}
            onchange={(e) =>
              onUpdateSettings({
                ...settings,
                interestConvention: (e.currentTarget as HTMLSelectElement)
                  .value as EngineSettings['interestConvention'],
              })}
          >
            <option value="monthly_12">Nominalzins / 12 (Standard-Annuitätendarlehen)</option>
            <option value="thirty_360">30/360 (Deutsche kaufmännische Zinsmethode)</option>
            <option value="act_360">act/360 (Kalendertage / 360)</option>
          </select>
        </div>

        <div>
          <label for="set-round" class="block text-xs font-semibold mb-1">Periodische Cent-Rundung</label>
          <select
            id="set-round"
            class="fs-input"
            value={settings.roundingMode}
            onchange={(e) =>
              onUpdateSettings({
                ...settings,
                roundingMode: (e.currentTarget as HTMLSelectElement)
                  .value as EngineSettings['roundingMode'],
              })}
          >
            <option value="half_up">Kaufmännisch (ROUND_HALF_UP)</option>
            <option value="half_even">Banker's Rounding (ROUND_HALF_EVEN)</option>
          </select>
        </div>
      </div>

      <div class="fs-card p-5 space-y-4">
        <h2 class="text-base font-semibold">Datenschutz & Dauerhafter Speicher</h2>

        <!-- User-controlled persistent storage opt-in -->
        <div
          class="p-3.5 rounded-md space-y-2 text-xs"
          style="background-color: var(--color-card-subtle); border: 1px solid var(--color-line);"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="font-semibold" style="color: var(--color-ink);">Browser-Speicherschutz</span>
            <span class="fs-badge {persistenceInfo.persisted ? 'fs-badge-confirmed' : 'fs-badge-planned'}">
              {persistenceInfo.persisted
                ? 'Geschützt (persistent)'
                : persistenceInfo.supported
                  ? 'Standard (nicht geschützt)'
                  : 'Nicht verfügbar'}
            </span>
          </div>
          <p style="color: var(--color-muted);">
            Du entscheidest selbst, ob der Browser deine lokalen Daten vor automatischer Bereinigung schützen soll.
            {#if persistenceInfo.usageBytes !== undefined}
              Aktuelle Belegung: <strong class="tabular-nums">{formatBytes(persistenceInfo.usageBytes)}</strong>.
            {/if}
          </p>
          {#if persistenceInfo.supported && !persistenceInfo.persisted}
            <button
              type="button"
              class="fs-btn-primary text-xs"
              onclick={handleRequestPersistentStorage}
            >
              Dauerhaften Speicher beim Browser anfragen
            </button>
          {/if}
          {#if persistenceRequested && !persistenceInfo.persisted}
            <p style="color: var(--color-zinsen);">
              Der Browser hat den Schutz aktuell nicht aktiviert (oft erst nach Lesezeichen/häufiger Nutzung). Nutze zusätzlich das JSON-Backup.
            </p>
          {/if}
        </div>

        <div class="text-xs space-y-2" style="color: var(--color-muted);">
          <p>
            Diese Anwendung arbeitet vollständig lokal in deinem Browser (IndexedDB). Es werden keine Finanzdaten an externe Server übertragen, kein Tracking eingesetzt und keine externen Schriftarten oder CDNs geladen.
          </p>
          <p>
            <strong style="color: var(--color-ink);">Hinweis:</strong> Lokale Browserdaten werden nicht automatisch verschlüsselt gespeichert und können beim Löschen des Browserprofils verloren gehen.
          </p>
        </div>

        <div class="flex flex-wrap gap-2 pt-2">
          <button type="button" class="fs-btn-secondary text-xs" onclick={onResetDemo}>
            Demo-Projekte neu laden
          </button>
          <button
            type="button"
            class="text-xs px-3 py-2 rounded-md font-semibold border cursor-pointer"
            style="border-color: var(--color-danger); color: var(--color-danger);"
            onclick={onClearAll}
          >
            Alle lokalen Daten löschen
          </button>
        </div>
      </div>
    </div>
  </section>
{/if}
