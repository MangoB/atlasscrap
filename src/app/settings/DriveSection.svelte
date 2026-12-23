<script lang="ts">
  import Cloud from '@lucide/svelte/icons/cloud';
  import { onDestroy, tick, untrack } from 'svelte';
  import { BackupLimitError, exportBackup, noteBackup } from '../../lib/backup/export';
  import { backupFileName, ZIP_LIMITS } from '../../lib/backup/format';
  import { db } from '../../lib/db/schema';
  import {
    download,
    KEEP,
    listBackups,
    trashOld,
    uploadBackup,
    type Download,
    type DriveBackup,
  } from '../../lib/drive/api';
  import { DriveError } from '../../lib/drive/error';
  import { t, type MessageKey } from '../../lib/i18n/index.svelte';
  import { isCurrent, tokenExpiry } from '../../lib/drive/auth';
  import { account, connect, signInEnded, signOut } from '../account.svelte';
  import SignIn from '../components/SignIn.svelte';
  import { formatWhen } from './when';

  let { onrestore }: { onrestore: (file: File) => Promise<boolean> } = $props();

  let files = $state.raw<DriveBackup[] | null>(null); // null: not known yet
  let mine = $state('');
  let busy = $state(false);
  let progress = $state<{ label: MessageKey; done: number; total: number } | null>(null);
  // keys, not text: they follow a language change
  let msg = $state<{ key: MessageKey; name?: string } | null>(null);
  let err = $state<MessageKey | null>(null);
  let ctl: AbortController | undefined;
  let paused = $state.raw<Download | null>(null); // a download that stopped part-way
  let backupButton: HTMLButtonElement | undefined = $state();
  let resumeButton: HTMLButtonElement | undefined = $state();
  let section: HTMLElement;
  let feedback: HTMLElement;
  // the list can be long: what happens is shown above it, so bring that into view
  const showFeedback = () => tick().then(() => feedback?.scrollIntoView({ block: 'nearest' }));

  // needs a stay on this page: leaving stops the transfer (nothing is half-saved, see lib/drive)
  onDestroy(() => ctl?.abort());

  /** One action at a time, with its errors shown here. `work` must ask for the token before anything else. */
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    const pressed = document.activeElement as HTMLElement | null;
    busy = true;
    msg = err = null;
    ctl = new AbortController();
    const { signal } = ctl;
    try {
      await work(signal);
    } catch (e) {
      if (signal.aborted) msg = { key: 'drive.cancelled' };
      else if (e instanceof BackupLimitError) err = 'backup.exportLimit';
      else fail(e);
    } finally {
      busy = false;
      progress = null;
    }
    if (msg || err) await showFeedback();
    // the pressed button was disabled meanwhile, or replaced by the next step: focus must not get lost
    await tick();
    if (document.activeElement === document.body)
      (pressed?.isConnected ? pressed : (backupButton ?? resumeButton))?.focus();
  }
  function fail(e: unknown) {
    const code = e instanceof DriveError ? e.code : 'failed';
    if (code === 'expired' || code === 'denied') signInEnded();
    err = `drive.err.${code}`;
  }

  /** Asks Google at once (still inside the click). Cancel works even if its window never answers. */
  const tokenFor = (signal: AbortSignal) =>
    new Promise<string>((resolve, reject) => {
      connect(signal).then(resolve, reject);
      progress = { label: 'drive.connecting', done: 0, total: 0 };
    });

  // signed in, here or in the top bar: show what is in the Drive
  async function load() {
    if (tokenExpiry() <= Date.now()) return signInEnded(); // never a popup without a press
    err = null;
    const token = await connect();
    try {
      mine = await installId();
      const found = await listBackups(token);
      if (isCurrent(token)) files = found;
    } catch (e) {
      if (isCurrent(token)) fail(e);
    }
  }
  $effect(() => {
    if (account.signedIn) untrack(() => void load());
    else files = null; // another account may be next
  });

  // signed out here or in the top bar: a transfer of that account stops (the end of the hour does not
  // stop one: an upload outlives its sign-in)
  const signOutsBefore = account.signOuts;
  $effect(() => {
    if (account.signOuts === signOutsBefore) return;
    untrack(() => {
      ctl?.abort();
      paused = null;
      msg = err = null;
    });
  });

  async function leave() {
    await signOut();
    await tick();
    section.querySelector<HTMLElement>('.sign-in .btn')?.focus();
  }

  /** A random id for this browser, so that each one tidies up only its own backups. */
  const installId = () =>
    db.transaction('rw', db.settings, async () => {
      const saved = await db.settings.get('installId');
      if (saved) return saved.value as string;
      const value = crypto.randomUUID();
      await db.settings.put({ key: 'installId', value });
      return value;
    });

  const backUp = () =>
    run(async (signal) => {
      const token = await tokenFor(signal);
      mine ||= await installId(); // pressed before the list came
      let coversUntil = 0;
      const show = (label: MessageKey) => (done: number, total: number) =>
        (progress = { label, done, total });
      show('drive.packing')(0, 0);
      void showFeedback();
      const blob = await exportBackup(undefined, {
        signal,
        onProgress: show('drive.packing'),
        record: (at) => (coversUntil = at),
      });
      show('drive.uploading')(0, blob!.size);
      const name = backupFileName();
      await uploadBackup(token, blob!, {
        name,
        install: mine,
        signal,
        onProgress: show('drive.uploading'),
      });
      // only now is it a backup: Drive holds every byte
      await noteBackup(coversUntil);
      msg = { key: 'drive.done', name };
      progress = null; // nothing left to wait for or cancel
      // tidying up is not part of the backup: if it fails, the next backup does it
      await trashOld(token, mine).catch(() => {});
      const found = await listBackups(token).catch(() => undefined);
      if (found && isCurrent(token)) files = found;
    });

  const restore = (d: Download) =>
    run(async (signal) => {
      const token = await tokenFor(signal);
      if (d.file.size > ZIP_LIMITS.zipBytes) {
        err = 'backup.err.too-large';
        return;
      }
      const show = (done: number, total: number) =>
        (progress = { label: 'drive.downloading', done, total });
      show(d.done, d.file.size);
      void showFeedback();
      paused = d;
      try {
        const file = await download(token, d, { signal, onProgress: show });
        paused = null;
        progress = null;
        // checked there like any other file; the choice, or what is wrong with it, shows there too
        if (await onrestore(file)) return;
        err = 'drive.err.busy';
        paused = d; // still here: pressing again does not download again
      } catch (e) {
        if (signal.aborted || (e instanceof DriveError && ['gone', 'failed'].includes(e.code)))
          paused = null;
        if (e instanceof DriveError && e.code === 'gone')
          files = files?.filter((f) => f.id !== d.file.id) ?? null;
        throw e;
      }
    });

  const size = (n: number) => `${(n && Math.max(0.1, n / 1024 / 1024)).toFixed(1)} MB`;
</script>

<svelte:window onbeforeunload={(e) => progress && e.preventDefault()} />

<section class="card sticker" aria-labelledby="drive-title" bind:this={section}>
  <h2 id="drive-title">{t('drive.title')}</h2>
  <p class="hint">{t('drive.intro')}</p>

  {#if !account.signedIn}
    <p class="state">{t('account.off')}</p>
    <SignIn ondone={() => tick().then(() => backupButton?.focus())} />
  {:else}
    <p class="state on">
      {account.email ? t('account.as', { email: account.email }) : t('account.on')}
    </p>
    <div class="row">
      <button
        type="button"
        class="btn btn-primary"
        bind:this={backupButton}
        onclick={backUp}
        disabled={busy}
      >
        <Cloud size={18} aria-hidden="true" />{t('drive.backup')}
      </button>
      <button type="button" class="btn" onclick={leave} disabled={busy}>
        {t('account.signOut')}
      </button>
    </div>
    <p class="hint">{t('drive.keep', { n: KEEP })}</p>
  {/if}

  <div class="feedback" bind:this={feedback}>
    <p role="status">
      {progress ? t(progress.label) : msg ? t(msg.key, { name: msg.name ?? '' }) : ''}
    </p>
    {#if progress}
      <div class="row">
        <progress
          value={progress.done ? progress.done / progress.total : undefined}
          aria-label={t(progress.label)}
        ></progress>
        {#if progress.label !== 'drive.packing' && progress.total}
          <span class="hint">{size(progress.done)} / {size(progress.total)}</span>
        {/if}
        <button type="button" class="btn" onclick={() => ctl?.abort()}>{t('common.cancel')}</button>
      </div>
    {/if}
    {#if err}<p role="alert" class="error">{t(err)}</p>{/if}
    {#if paused && !busy}
      <div>
        <button type="button" class="btn" bind:this={resumeButton} onclick={() => restore(paused!)}>
          {t('drive.resume')}
        </button>
      </div>
    {/if}
  </div>

  {#if account.signedIn}
    <h3>{t('drive.files')}</h3>
    {#if !files}
      {#if err}
        <div><button type="button" class="btn" onclick={load}>{t('common.retry')}</button></div>
      {:else}<p class="hint">{t('drive.loading')}</p>{/if}
    {:else if files.length}
      <ul>
        {#each files as f (f.id)}
          <li>
            <span>
              {formatWhen(f.createdAt)}
              <span class="hint">
                · {size(f.size)}{f.install === mine ? ` · ${t('drive.thisBrowser')}` : ''}
              </span>
            </span>
            <button
              type="button"
              class="btn"
              aria-label={t('drive.restoreOf', { when: formatWhen(f.createdAt) })}
              onclick={() =>
                restore(paused?.file.id === f.id ? paused : { file: f, parts: [], done: 0 })}
              disabled={busy}
            >
              {t('drive.restore')}
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="hint">{t('drive.empty')}</p>
    {/if}
  {/if}
</section>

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
  h3 {
    margin: var(--space-2) 0 0;
    font-size: 16px;
  }
  p {
    margin: 0;
  }
  .hint {
    color: var(--muted);
    font-size: 14px;
  }
  .state {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .state::before {
    content: '';
    width: 12px;
    height: 12px;
    flex: none;
    border: 2px solid var(--muted);
    border-radius: 50%;
  }
  .state.on::before {
    background: var(--ok);
    border-color: var(--ok);
  }
  .error {
    color: var(--danger);
  }
  .feedback {
    display: grid;
    gap: var(--space-2);
    scroll-margin: var(--space-4);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  progress {
    flex: 1;
    min-width: 160px;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2) 0;
    border-top: 1px solid var(--line);
  }
  li .btn {
    flex: none;
  }
</style>
