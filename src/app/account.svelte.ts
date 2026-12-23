// The Google sign-in as the whole app sees it: the top bar and the Drive section show the same state.
import { db } from '../lib/db/schema';
import { accountEmail } from '../lib/drive/api';
import { forgetToken, getToken, loadGoogle, tokenExpiry } from '../lib/drive/auth';
import { DriveError, type DriveErrorCode } from '../lib/drive/error';

/** Which account was used here last (its email): kept on this device only, never the token. */
const ACCOUNT_KEY = 'driveAccount';

export const account = $state({
  signedIn: false,
  /** the email in use or, while signed out, the one used last time */
  email: '',
  connecting: false,
  error: null as DriveErrorCode | null,
});

if (typeof indexedDB !== 'undefined')
  db.settings.get(ACCOUNT_KEY).then(
    (row) => (account.email ||= typeof row?.value === 'string' ? row.value : ''),
    () => {},
  );

let timer: ReturnType<typeof setTimeout> | undefined;

/** The sign-in ended (it lasts about an hour, or Google refused it); the account is remembered. */
export function signInEnded() {
  clearTimeout(timer);
  forgetToken();
  account.signedIn = false;
}

/**
 * The current token, or a new one through Google's window. Call it straight from a click once Google's
 * script is loaded, or browsers block the window. An abort works even if the window never answers.
 */
export async function connect(signal?: AbortSignal, choose = false): Promise<string> {
  const token = await new Promise<string>((resolve, reject) => {
    getToken({ account: account.email, choose }).then(resolve, reject);
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  account.error = null;
  if (!account.signedIn) {
    account.signedIn = true;
    void showEmail(token);
  }
  clearTimeout(timer);
  timer = setTimeout(signInEnded, tokenExpiry() - Date.now());
  return token;
}

async function showEmail(token: string) {
  // only a label: without it the app says "signed in" and no more
  const email = await accountEmail(token).catch(() => undefined);
  if (!account.signedIn || !email) return;
  account.email = email;
  await db.settings.put({ key: ACCOUNT_KEY, value: email }).catch(() => {});
}

let attempt: AbortController | undefined;

/** The sign-in button. True once signed in; otherwise `account.error` says why (or it was cancelled). */
export async function signIn(choose = false): Promise<boolean> {
  attempt?.abort();
  const mine = (attempt = new AbortController());
  account.connecting = true;
  account.error = null;
  try {
    await loadGoogle();
    mine.signal.throwIfAborted();
    await connect(mine.signal, choose);
    return true;
  } catch (e) {
    if (!mine.signal.aborted) account.error = e instanceof DriveError ? e.code : 'failed';
    return false;
  } finally {
    if (attempt === mine) account.connecting = false;
  }
}

export function cancelSignIn() {
  attempt?.abort();
  account.connecting = false;
}

/** Signs out here and forgets which account it was. */
export async function signOut() {
  signInEnded();
  account.email = '';
  account.error = null;
  await db.settings.delete(ACCOUNT_KEY).catch(() => {});
}
