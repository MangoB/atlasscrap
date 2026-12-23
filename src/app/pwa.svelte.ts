import { t } from '../lib/i18n/index.svelte';
import { showToast } from './components/toast.svelte';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const pwa = $state<{ offlineReady: boolean; installPrompt?: InstallPrompt }>({
  offlineReady: false,
});

const FOREVER = 2 ** 31 - 1; // the longest setTimeout
const HOUR = 3_600_000;

/** Called once at startup: the browser offers its install prompt early, before settings opens. */
export function startPwa() {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // no banner over the map; settings has the button
    pwa.installPrompt = e as InstallPrompt;
  });
  addEventListener('appinstalled', () => (pwa.installPrompt = undefined));
  // no service worker (private window, blocked storage): the site works as before, online only
  if (import.meta.env.PROD && 'serviceWorker' in navigator) register().catch(() => {});
}

async function register() {
  const sw = navigator.serviceWorker;
  let controlled = !!sw.controller;

  // Never reload on our own: a note may be half typed. The user presses the button.
  const offer = (worker: ServiceWorker) =>
    showToast(
      t('pwa.update'),
      {
        label: t('pwa.updateNow'),
        run: () => {
          const reload = () => worker.state === 'activated' && location.reload();
          worker.addEventListener('statechange', reload);
          reload(); // another tab may have activated it already
          worker.postMessage({ type: 'SKIP_WAITING' });
        },
      },
      FOREVER,
      'update',
    );

  sw.addEventListener('controllerchange', () => {
    // this page still runs the old code: another tab updated, or the user stayed when asked to leave
    if (controlled)
      showToast(
        t('pwa.updated'),
        { label: t('common.reload'), run: () => location.reload() },
        FOREVER,
        'update',
      );
    controlled = true;
  });

  const reg = await sw.register('/sw.js');
  const watch = (worker: ServiceWorker | null) =>
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && reg.active) offer(worker);
      if (worker.state === 'activated') pwa.offlineReady = true;
    });
  pwa.offlineReady = !!reg.active;
  if (reg.waiting && reg.active) offer(reg.waiting);
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));

  // an installed app can stay open for days: look for a new version when the user comes back
  let checked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - checked < HOUR) return;
    checked = Date.now();
    reg.update().catch(() => {}); // offline
  });
}

export async function install() {
  const e = pwa.installPrompt;
  pwa.installPrompt = undefined; // a prompt can be used once; the browser sends a new one
  await e?.prompt();
}

export const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;

/** iPhone and iPad have no install prompt; an iPad presents itself as a Mac with a touch screen. */
export const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
