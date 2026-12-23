// Google sign-in for Drive (Google Identity Services, token model). Nothing of Google's loads before
// the user asks for Drive, and the token lives in memory only: closing the page forgets it.
import { DriveError } from './error';

/** Public by design; this flow has no client secret. The allowed origins are set in Google Cloud. */
const CLIENT_ID = '695375565712-ae65fq2a43mdor7nfedfml5gc3movdbu.apps.googleusercontent.com';
/** Only files this app created: it can never see the rest of the user's Drive. */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCRIPT = 'https://accounts.google.com/gsi/client';

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}
interface OAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback: (e: { type?: string }) => void;
  }): { requestAccessToken(o?: { prompt?: string; login_hint?: string }): void };
  hasGrantedAllScopes(r: TokenResponse, scope: string): boolean;
}
const oauth2 = () =>
  (globalThis as { google?: { accounts?: { oauth2?: OAuth2 } } }).google?.accounts?.oauth2;

let loading: Promise<void> | undefined;
export function loadGoogle(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => (oauth2() ? resolve() : reject(new DriveError('failed')));
    script.onerror = () => {
      script.remove();
      reject(new DriveError('offline'));
    };
    document.head.append(script);
  }).catch((e) => {
    loading = undefined; // the next press tries again
    throw e;
  });
  return loading;
}

let token: { value: string; expiresAt: number } | undefined;

export function forgetToken() {
  token = undefined;
}

/** When the current sign-in ends (a timestamp); 0 without one. */
export const tokenExpiry = () => token?.expiresAt ?? 0;

/** False once another sign-in, a sign-out or the end of the hour replaced this token. */
export const isCurrent = (value: string) => token?.value === value;

/**
 * The current token, or a new one through Google's popup. Call it first thing in a click handler, once
 * `loadGoogle` is done: browsers block a popup that opens later.
 */
export function getToken({
  account,
  choose,
  wanted = () => true,
}: { account?: string; choose?: boolean; wanted?: () => boolean } = {}) {
  if (!choose && token && Date.now() < token.expiresAt) return Promise.resolve(token.value);
  return new Promise<string>((resolve, reject) => {
    const google = oauth2();
    if (!google) return reject(new DriveError('failed'));
    google
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        callback: (r) => {
          // cancelled or signed out while Google's window was open: this answer signs nobody in
          if (!wanted()) return reject(new DriveError('popup-closed'));
          if (r.error || !r.access_token)
            return reject(new DriveError(r.error === 'access_denied' ? 'denied' : 'failed'));
          // Google lets the user untick the permission and still finish signing in
          if (!google.hasGrantedAllScopes(r, SCOPE)) return reject(new DriveError('denied'));
          token = {
            value: r.access_token,
            expiresAt: Date.now() + (Number(r.expires_in ?? 0) - 60) * 1000,
          };
          resolve(token.value);
        },
        error_callback: (e) =>
          reject(
            new DriveError(
              e.type === 'popup_closed'
                ? 'popup-closed'
                : e.type === 'popup_failed_to_open'
                  ? 'popup-blocked'
                  : 'failed',
            ),
          ),
      })
      // consent is asked the first time only; the account used last time is filled in
      .requestAccessToken({
        prompt: choose ? 'select_account' : '',
        ...(account && !choose ? { login_hint: account } : {}),
      });
  });
}
