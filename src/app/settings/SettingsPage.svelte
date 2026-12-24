<script lang="ts">
  import TopBar from '../components/TopBar.svelte';
  import { db, isLive, type RegionState, type Trip } from '../../lib/db/schema';
  import { live } from '../../lib/db/live.svelte';
  import { isKnownRegion } from '../../lib/geo/regions';
  import { i18n, setLocale, t } from '../../lib/i18n/index.svelte';
  import { prefs, setEra } from '../prefs.svelte';
  import BackupSection from './BackupSection.svelte';
  import DriveSection from './DriveSection.svelte';
  import InstallSection from './InstallSection.svelte';
  import StorageSection from './StorageSection.svelte';

  let backup: BackupSection;

  // ids kept from a backup or another map version: stored, never counted (§2.1)
  const unknown = live(
    () => 0,
    async () => {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local, returned as an array
      const ids = new Set<string>();
      for (const r of await db.regions.toArray())
        if (isLive<RegionState>(r) && r.status !== 'none' && !isKnownRegion(r.regionId))
          ids.add(r.regionId);
      for (const tr of await db.trips.toArray())
        if (isLive<Trip>(tr)) for (const id of tr.regionIds) if (!isKnownRegion(id)) ids.add(id);
      return [...ids].sort();
    },
  );

  // ---- clear everything (settings too: the app starts fresh, with the welcome card)
  let confirm: HTMLDialogElement;
  let clearing = $state(false);
  let clearFailed = $state(false);
  async function clearAll() {
    clearing = true;
    confirm.close();
    db.close();
    try {
      await db.delete();
    } catch {
      clearing = false;
      clearFailed = true;
      return;
    }
    location.replace('#/map');
    location.reload();
  }
</script>

<TopBar />
<main class="settings">
  <h1>{t('nav.settings')}</h1>

  <div class="cols">
    <div class="half">
      <div class="col a">
        <DriveSection onrestore={(file) => backup.importFile(file)} />
        <BackupSection bind:this={backup} />
      </div>
      <div class="col b">
        <section class="card sticker" aria-labelledby="general-title">
          <h2 id="general-title">{t('settings.general')}</h2>
          <fieldset>
            <legend>{t('lang.label')}</legend>
            <label>
              <input
                type="radio"
                name="lang"
                checked={i18n.locale === 'th'}
                onchange={() => setLocale('th')}
              /> ไทย
            </label>
            <label>
              <input
                type="radio"
                name="lang"
                checked={i18n.locale === 'en'}
                onchange={() => setLocale('en')}
              /> English
            </label>
          </fieldset>
          <fieldset>
            <legend>{t('settings.era')}</legend>
            <label>
              <input
                type="radio"
                name="era"
                checked={prefs.era === 'be'}
                onchange={() => setEra('be')}
              />
              {t('settings.eraBe')}
            </label>
            <label>
              <input
                type="radio"
                name="era"
                checked={prefs.era === 'ce'}
                onchange={() => setEra('ce')}
              />
              {t('settings.eraCe')}
            </label>
            <p class="hint">{t('settings.eraHint')}</p>
          </fieldset>
        </section>
      </div>
    </div>
    <div class="half">
      <div class="col c">
        <InstallSection />
        <StorageSection />
      </div>
      <div class="col d">
        {#if unknown.current?.length}
          <section class="card sticker" aria-labelledby="unknown-title">
            <h2 id="unknown-title">{t('settings.unknown')}</h2>
            <p class="hint">{t('settings.unknownHint')}</p>
            <ul class="ids">
              {#each unknown.current as id (id)}<li><code>{id}</code></li>{/each}
            </ul>
          </section>
        {/if}
        <section class="card sticker" aria-labelledby="danger-title">
          <h2 id="danger-title">{t('settings.clear')}</h2>
          <p class="hint">{t('settings.clearHint')}</p>
          <div>
            <button
              type="button"
              class="btn btn-danger"
              disabled={clearing}
              onclick={() => confirm.showModal()}
            >
              {t('settings.clearButton')}
            </button>
          </div>
          {#if clearFailed}<p role="alert" class="error">{t('settings.clearFailed')}</p>{/if}
        </section>
        <section class="card sticker" aria-labelledby="about-title">
          <h2 id="about-title">{t('settings.about')}</h2>
          <p>
            {t('settings.privacy')}
            <a href="/privacy" target="_blank">{t('settings.privacyLink')}</a>
          </p>
          <ul class="credits">
            <li>
              {t('settings.creditMap')}
              <a href="https://www.naturalearthdata.com/" rel="noopener noreferrer" target="_blank">
                Natural Earth
              </a>
              ({t('settings.publicDomain')})
            </li>
            <li>libheif-js (LGPL-3.0), {t('settings.creditHeic')}</li>
            <li>Noto Sans Thai (SIL OFL 1.1), Lucide icons (ISC)</li>
            <li>
              Svelte, d3, topojson-client, Dexie, valibot, zip.js, exifr, Workbox (MIT / ISC /
              Apache-2.0 / BSD-3-Clause)
            </li>
          </ul>
          <p><a href="/THIRD_PARTY_LICENSES.txt" target="_blank">{t('settings.licenses')}</a></p>
        </section>
      </div>
    </div>
  </div>
</main>

<dialog bind:this={confirm} aria-labelledby="clear-title">
  <h2 id="clear-title">{t('settings.clearTitle')}</h2>
  <p>{t('settings.clearBody')}</p>
  <p>
    <button
      type="button"
      class="link"
      onclick={() => {
        confirm.close();
        void backup.runExport();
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
    <button type="button" class="btn btn-danger" onclick={clearAll}>
      {t('settings.clearConfirm')}
    </button>
  </div>
</dialog>

<style>
  .settings {
    flex: 1;
    min-height: 0;
    overflow: auto;
    position: relative; /* holds the hidden file input: else it stretches the page */
    padding: var(--space-5) var(--space-4);
  }
  h1 {
    margin: 0 0 var(--space-4);
  }
  .settings > :global(*) {
    max-width: 1720px;
    margin-inline: auto;
  }
  /* four blocks (a to d): under each other on phones, two and two of about the same height on
     tablets and small windows, then three columns: a, b over c, d */
  .cols,
  .half,
  .col {
    display: grid;
    gap: var(--space-5);
    align-content: start;
    min-width: 0;
  }
  @media (min-width: 720px) {
    .cols {
      grid-template-columns: 1fr 1fr;
    }
  }
  @media (min-width: 1200px) {
    .cols {
      grid-template: auto 1fr / repeat(3, 1fr);
    }
    .half {
      display: contents;
    }
    .a {
      grid-area: 1 / 1 / span 2;
    }
    .b {
      grid-area: 1 / 2;
    }
    .c {
      grid-area: 2 / 2;
    }
    .d {
      grid-area: 1 / 3 / span 2;
    }
  }
  .card {
    padding: var(--space-4) var(--space-5);
    display: grid;
    gap: var(--space-2);
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  p {
    margin: 0;
  }
  .hint {
    color: var(--muted);
    font-size: 14px;
  }
  fieldset {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    font-weight: 600;
    margin-bottom: var(--space-1);
  }
  .error {
    color: var(--danger);
  }
  .ids {
    margin: 0;
    padding-left: 1.2em;
  }
  .credits {
    margin: 0;
    padding-left: 1.2em;
    display: grid;
    gap: var(--space-1);
    font-size: 14px;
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
