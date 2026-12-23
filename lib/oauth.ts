// Sign-in with the university account or ThaID: OAuth 2.0 authorization code flow with state and PKCE.
import { createHash, randomBytes } from 'node:crypto';
import { citizenId, goodCitizenKey, isCitizenId } from './citizenId.ts';
import { MAX_STAFF_CODE, staffCode } from './staffCode.ts';

export type Provider = 'sso' | 'thaid';
export type OAuthConfig = {
  provider: Provider;
  startUrl: string;
  redirectUri: string;
  authorizeUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
  clientId: string;
  clientSecret: string;
  /** Where the answer holds the staff code or citizen ID. */
  idField: string;
  scope: string;
  tokenAuth: 'post' | 'basic';
};

const REQUIRED = ['OAUTH_AUTHORIZE_URL', 'OAUTH_TOKEN_URL', 'OAUTH_USERINFO_URL', 'OAUTH_CLIENT_ID', 'OAUTH_CLIENT_SECRET', 'OAUTH_STAFF_FIELD'] as const;
const TIMEOUT_MS = 10_000;

/** Tokens and the client secret travel to these addresses, so only this machine may skip HTTPS. */
function safeUrl(value: string): URL | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) ? url : null;
}

/** Neither field is set when sign-in with the university account is simply not in use. */
export function readOAuthConfig(env: Record<string, string | undefined>): { config?: OAuthConfig; problem?: string } {
  const get = (key: string) => env[key]?.trim() ?? '';
  if (!REQUIRED.some(get)) return {};
  const missing = ['APP_URL', ...REQUIRED].filter((key) => !get(key));
  if (missing.length) return { problem: `missing ${missing.join(', ')}` };
  const unsafe = ['APP_URL', 'OAUTH_AUTHORIZE_URL', 'OAUTH_TOKEN_URL', 'OAUTH_USERINFO_URL'].filter((key) => !safeUrl(get(key)));
  if (unsafe.length) return { problem: `not an https address: ${unsafe.join(', ')}` };
  const tokenAuth = get('OAUTH_TOKEN_AUTH') || 'post';
  if (tokenAuth !== 'post' && tokenAuth !== 'basic') return { problem: 'OAUTH_TOKEN_AUTH must be post or basic' };
  const { origin } = safeUrl(get('APP_URL'))!;
  return {
    config: {
      provider: 'sso',
      startUrl: `${origin}/login/sso`,
      redirectUri: `${origin}/login/sso/callback`,
      authorizeUrl: get('OAUTH_AUTHORIZE_URL'),
      tokenUrl: get('OAUTH_TOKEN_URL'),
      userinfoUrl: get('OAUTH_USERINFO_URL'),
      clientId: get('OAUTH_CLIENT_ID'),
      clientSecret: get('OAUTH_CLIENT_SECRET'),
      idField: get('OAUTH_STAFF_FIELD'),
      scope: get('OAUTH_SCOPE'),
      tokenAuth,
    },
  };
}

const THAID = 'https://imauth.bora.dopa.go.th'; // for trials: https://imauthsbx.bora.dopa.go.th

/** The addresses are the ones ThaID lists at /.well-known/openid-configuration, closing slashes included. */
export function readThaidConfig(env: Record<string, string | undefined>): { config?: OAuthConfig; problem?: string } {
  const get = (key: string) => env[key]?.trim() ?? '';
  const required = ['THAID_CLIENT_ID', 'THAID_CLIENT_SECRET'];
  if (!required.some(get)) return {};
  const missing = ['APP_URL', 'CITIZEN_ID_KEY', ...required].filter((key) => !get(key));
  if (missing.length) return { problem: `missing ${missing.join(', ')}` };
  if (!goodCitizenKey(get('CITIZEN_ID_KEY'))) return { problem: 'CITIZEN_ID_KEY is too short' };
  const app = safeUrl(get('APP_URL'));
  const issuer = safeUrl(get('THAID_ISSUER') || THAID);
  if (!app || !issuer) return { problem: `not an https address: ${app ? 'THAID_ISSUER' : 'APP_URL'}` };
  return {
    config: {
      provider: 'thaid',
      startUrl: `${app.origin}/login/thaid`,
      redirectUri: `${app.origin}/login/thaid/callback`,
      authorizeUrl: `${issuer.origin}/api/v2/oauth2/auth/`,
      tokenUrl: `${issuer.origin}/api/v2/oauth2/token/`,
      userinfoUrl: `${issuer.origin}/api/v2/oauth2/userinfo/`,
      clientId: get('THAID_CLIENT_ID'),
      clientSecret: get('THAID_CLIENT_SECRET'),
      idField: 'pid',
      scope: 'openid pid',
      tokenAuth: 'basic',
    },
  };
}

const NAMES: Record<Provider, string> = { sso: 'University sign-in', thaid: 'ThaID sign-in' };
export const providerName = (provider: Provider) => NAMES[provider];
const reported: Partial<Record<Provider, string>> = {};
export function oauthConfig(provider: Provider): OAuthConfig | null {
  const { config, problem } = (provider === 'thaid' ? readThaidConfig : readOAuthConfig)(process.env);
  if (problem && problem !== reported[provider]) console.error(`${NAMES[provider]} is off: ${problem}`);
  reported[provider] = problem;
  return config ?? null;
}
/** True when either way is on. Passwords are then for admins only. */
export const ssoEnabled = () => [oauthConfig('sso'), oauthConfig('thaid')].some(Boolean);

export type OAuthErrorKind = 'cancelled' | 'expired' | 'failed' | 'no-code';
export class OAuthError extends Error {
  kind: OAuthErrorKind;
  constructor(kind: OAuthErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Returns where to send the person, and a value to keep in their browser until they come back. */
export function beginSignIn(c: OAuthConfig): { url: string; pending: string } {
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL(c.authorizeUrl);
  const params = {
    response_type: 'code',
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    ...(c.scope && { scope: c.scope }),
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return { url: url.href, pending: `${state}.${verifier}` };
}

/** Never puts a response body in the error: it can hold tokens or personal data. */
async function getJson(step: string, url: string, init: RequestInit, timeout: number): Promise<unknown> {
  try {
    const res = await fetch(url, { ...init, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(timeout) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json().catch((e) => { throw e.name === 'SyntaxError' ? new Error('the answer is not JSON') : e; });
  } catch (e) {
    throw new OAuthError('failed', `${step}: ${(e as Error).message}`);
  }
}

const field = (data: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((at, key) => (at !== null && typeof at === 'object' && Object.hasOwn(at, key) ? (at as Record<string, unknown>)[key] : undefined), data);

/** Returns the staff code or citizen ID, or an empty string when it is not usable. */
function identity(provider: Provider, value: unknown): string {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return '';
  if (provider === 'thaid') {
    const id = citizenId(String(value));
    return isCitizenId(id) ? id : '';
  }
  const staff = staffCode(String(value));
  return staff.length <= MAX_STAFF_CODE ? staff : '';
}

/** Checks the callback and returns the staff code (university) or citizen ID (ThaID) of the person who signed in. */
export async function finishSignIn(c: OAuthConfig, params: URLSearchParams, pending: string | undefined, timeout = TIMEOUT_MS): Promise<string> {
  const [state, verifier] = pending?.split('.') ?? [];
  if (!state || !verifier || params.get('state') !== state) throw new OAuthError('expired', 'state does not match');
  const error = params.get('error');
  if (error) throw new OAuthError(error === 'access_denied' ? 'cancelled' : 'failed', `authorize: ${JSON.stringify(error.slice(0, 100))}`);
  const code = params.get('code');
  if (!code) throw new OAuthError('failed', 'authorize: no code');

  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: c.redirectUri, code_verifier: verifier });
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (c.tokenAuth === 'basic') headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(c.clientId)}:${encodeURIComponent(c.clientSecret)}`).toString('base64')}`;
  else {
    form.set('client_id', c.clientId);
    form.set('client_secret', c.clientSecret);
  }
  const granted = await getJson('token', c.tokenUrl, { method: 'POST', headers, body: form }, timeout);
  const token = field(granted, 'access_token');
  if (typeof token !== 'string' || !token) throw new OAuthError('failed', 'token: no access_token');

  // ThaID may already give the number here. Both answers come straight from it over HTTPS.
  let value = c.provider === 'thaid' ? field(granted, c.idField) : undefined;
  value ||= field(await getJson('userinfo', c.userinfoUrl, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } }, timeout), c.idField);
  const id = identity(c.provider, value);
  if (!id) throw new OAuthError('no-code', `userinfo: no usable value at ${c.idField}`);
  return id;
}
