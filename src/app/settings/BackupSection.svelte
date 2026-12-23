<script lang="ts">
  import Download from '@lucide/svelte/icons/download';
  import Upload from '@lucide/svelte/icons/upload';
  import { onDestroy, onMount } from 'svelte';
  import { discardStaged } from '../../lib/backup/import';
  import { BackupLimitError, exportBackup, LAST_BACKUP_KEY } from '../../lib/backup/export';
  import { backupFileName } from '../../lib/backup/format';
  import { db } from '../../lib/db/schema';
  import { live } from '../../lib/db/live.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { formatWhen } from './when';
  import { createImporter } from './importer';
  import { ensurePersisted } from '../storage';
  import { LAST_IMPORT_KEY } from '../../lib/backup/reminder';

  type SavePicker = (o: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{ name: string; createWritable(): Promise<WritableStream<Uint8Array>> }>;

  const last = live(
    () => 0,
    () => db.settings.get(LAST_BACKUP_KEY),
  );

  // ---- export (AC-B1)
  let exporting = $state<{ done: number; total: number } | null>(null);
  let exportCtl: AbortController | undefined;
  let exportMsg = $state('');
  let exportErr = $state('');

  export async function runExport() {
    if (exporting) return;
    exportMsg = exportErr = '';
    let name = backupFileName();
    let out: WritableStream<Uint8Array> | undefined;
    const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({
          suggestedName: name,
          types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }],
        });
        out = await handle.createWritable();
        name = handle.name; // what the user chose
      } catch (e) {
        if ((e as Error).name === 'AbortError') return; // the user closed the picker
        out = undefined;
      }
    }
    exportCtl = new AbortController();
    exporting = { done: 0, total: 0 };
    try {
      const blob = await exportBackup(out, {
        signal: exportCtl.signal,
        onProgress: (done, total) => (exporting = { done, total }),
      });
      if (blob) download(blob, name);
      exportMsg = t('backup.exported', { name });
    } catch (e) {
      if (exportCtl.signal.aborted) exportMsg = t('backup.exportCancelled');
      else
        exportErr =
          e instanceof BackupLimitError ? t('backup.exportLimit') : t('backup.exportFailed');
    } finally {
      exporting = null;
    }
  }
  function download(blob: Blob, name: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000); // a download, not a page: revoked once started
  }

  // ---- import (AC-B2, B3, B4)
  type Summary = { trips: number; photos: number; regions: number; exportedAt: number };
  let importer: ReturnType<typeof createImporter> | undefined;
  let reading = $state<{ done: number; total: number } | null>(null);
  let summary = $state<Summary | null>(null);
  let mode = $state<'merge' | 'replace'>('merge');
  let importing = $state(false);
  let importMsg = $state('');
  let importErr = $state('');
  let confirm: HTMLDialogElement;

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) await importFile(file);
  }
  /** Reads a backup file and shows what it holds; the user then chooses merge or replace.
   * False: another file is being read or imported. */
  export async function importFile(file: File): Promise<boolean> {
    if (reading || importing) return false;
    await importer?.cancel();
    importMsg = importErr = '';
    summary = null;
    mode = 'merge';
    reading = { done: 0, total: 0 };
    importer = createImporter((done, total) => (reading = { done, total }));
    try {
      summary = await importer.read(file);
    } catch (err) {
      importer.dispose();
      importer = undefined;
      const code = (err as Error).message;
      if (code !== 'cancelled') importErr = t(`backup.err.${errKey(code)}`);
    } finally {
      reading = null;
    }
    return true;
  }
  const CODES = [
    'not-zip',
    'wrong-app',
    'newer',
    'too-large',
    'unsafe',
    'invalid',
    'missing-file',
    'too-many',
    'quota',
    'busy',
  ] as const;
  const errKey = (code: string) =>
    (CODES as readonly string[]).includes(code) ? (code as (typeof CODES)[number]) : 'failed';

  async function cancelImport() {
    await importer?.cancel();
    importer = undefined;
    summary = null;
    reading = null;
  }
  function start() {
    if (mode === 'replace') confirm.showModal();
    else void commit();
  }
  async function commit() {
    confirm.close();
    if (!importer) return;
    importing = true;
    try {
      const r = await importer.commit(mode);
      importMsg = t('backup.imported', r);
      ensurePersisted();
      // the reminder (§2.5): replace = this device now equals a backup file; merge = new, unbacked data
      await db.settings
        .put(
          mode === 'replace'
            ? { key: LAST_BACKUP_KEY, value: Date.now() }
            : { key: LAST_IMPORT_KEY, value: Date.now() },
        )
        .catch(() => {});
    } catch (err) {
      importErr = t(`backup.err.${errKey((err as Error).message)}`);
    } finally {
      importing = false;
      importer = undefined;
      summary = null;
    }
  }
  // leaving mid-commit lets the worker finish (it is one transaction either way); otherwise stop it
  onDestroy(() => void (importing ? undefined : importer?.cancel()));
  // a reload during an earlier import can leave staged photos behind
  onMount(() => void discardStaged().catch(() => {}));
  let summaryEl: HTMLElement | undefined = $state();
  let errorEl: HTMLElement | undefined = $state();
  // the next step is here: move there (and screen readers read it), with its buttons in view
  $effect(() => {
    const at = summaryEl ?? errorEl;
    at?.focus();
    at?.closest('.summary')?.scrollIntoView({ block: 'nearest' });
  });

  const pct = (p: { done: number; total: number }) => (p.total ? p.done / p.total : undefined);
</script>

<section class="card sticker" aria-labelledby="backup-title">
  <h2 id="backup-title">{t('backup.title')}</h2>
  <p class="hint">{t('backup.intro')}</p>
  <p class="hint">
    {last.current
      ? t('backup.last', { when: formatWhen(last.current.value as number) })
      : t('backup.never')}
  </p>

  <div class="row">
    <button type="button" class="btn btn-primary" onclick={runExport} disabled={!!exporting}>
      <Download size={18} aria-hidden="true" />{t('backup.export')}
    </button>
    <span class="hint">{t('backup.notEncrypted')}</span>
  </div>
  {#if exporting}
    <div class="row">
      <progress value={pct(exporting)} aria-label={t('backup.exporting')}></progress>
      <button type="button" class="btn" onclick={() => exportCtl?.abort()}>
        {t('common.cancel')}
      </button>
    </div>
  {/if}
  <p role="status" class="msg">{exportMsg}</p>
  {#if exportErr}<p role="alert" class="error">{exportErr}</p>{/if}

  <hr />

  <div class="row">
    <label class="btn">
      <Upload size={18} aria-hidden="true" />{t('backup.import')}
      <input
        class="visually-hidden"
        type="file"
        accept=".zip,application/zip"
        onchange={pick}
        disabled={!!reading || importing}
      />
    </label>
  </div>
  {#if reading}
    <div class="row">
      <progress value={pct(reading)} aria-label={t('backup.reading')}></progress>
      <button type="button" class="btn" onclick={cancelImport}>{t('common.cancel')}</button>
    </div>
  {/if}

  {#if summary}
    <div class="summary">
      <p tabindex="-1" bind:this={summaryEl}>
        {t('backup.contains', {
          trips: summary.trips,
          photos: summary.photos,
          regions: summary.regions,
          when: formatWhen(summary.exportedAt),
        })}
      </p>
      <fieldset>
        <legend>{t('backup.how')}</legend>
        <label><input type="radio" bind:group={mode} value="merge" /> {t('backup.merge')}</label>
        <label>
          <input type="radio" bind:group={mode} value="replace" />
          {t('backup.replace')}
        </label>
      </fieldset>
      <div class="row">
        <button
          type="button"
          class="btn {mode === 'replace' ? 'btn-danger' : 'btn-primary'}"
          onclick={start}
          disabled={importing}
        >
          {t('backup.apply')}
        </button>
        <button type="button" class="btn" onclick={cancelImport} disabled={importing}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  {/if}
  <p role="status" class="msg">{importing ? t('backup.applying') : importMsg}</p>
  {#if importErr}<p role="alert" class="error" tabindex="-1" bind:this={errorEl}>
      {importErr}
    </p>{/if}
</section>

<dialog bind:this={confirm} aria-labelledby="replace-title">
  <h2 id="replace-title">{t('backup.replaceTitle')}</h2>
  <p>{t('backup.replaceBody')}</p>
  <p>
    <!-- closes the dialog: the user sees the export finish, then chooses to replace -->
    <button
      type="button"
      class="link"
      onclick={() => {
        confirm.close();
        void runExport();
      }}
    >
      {t('backup.exportFirst')}
    </button>
  </p>
  <div class="dialog-actions">
    <!-- autofocus: the safe choice is focused first -->
    <!-- svelte-ignore a11y_autofocus -->
    <button type="button" class="btn" autofocus onclick={() => confirm.close()}>
      {t('common.cancel')}
    </button>
    <button type="button" class="btn btn-danger" onclick={commit}>
      {t('backup.replaceConfirm')}
    </button>
  </div>
</dialog>

<style>
  .card {
    padding: var(--space-4) var(--space-5);
    display: grid;
    gap: var(--space-2);
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  label.btn {
    position: relative; /* holds the hidden input: else it stretches the page */
    cursor: pointer;
  }
  label.btn:focus-within {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  progress {
    flex: 1;
    min-width: 160px;
  }
  .msg {
    margin: 0;
  }
  .msg:empty {
    min-height: 0;
  }
  .error {
    margin: 0;
    color: var(--danger);
  }
  hr {
    width: 100%;
    border: 0;
    border-top: 1px solid var(--control-border);
  }
  .summary {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: var(--border-w) solid var(--control-border);
    border-radius: var(--radius);
  }
  .summary p {
    margin: 0;
  }
  fieldset {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    border: 0;
    padding: 0;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--primary);
    text-decoration: underline;
    font: inherit;
    cursor: pointer;
  }
  dialog {
    max-width: 440px;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
  }
  .dialog-actions {
    display: flex;
    justify-content: end;
    gap: var(--space-2);
  }
</style>
