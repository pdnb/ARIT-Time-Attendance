import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { beginSignIn, finishSignIn, OAuthError, readOAuthConfig, type OAuthConfig } from '../lib/oauth.ts';
import { mockEnv, mockSso, type MockSso } from './mock-sso.ts';

let sso: MockSso;
let config: OAuthConfig;
before(async () => { sso = await mockSso(); });
after(() => sso.close());
beforeEach(() => {
  sso.fail = '';
  sso.profile = (staff) => ({ data: { staff_id: staff } });
  config = readOAuthConfig(mockEnv(sso.url)).config!;
});

/** Follows the sign-in page the way a browser would and returns what the callback receives. */
async function visit(link: string, c = config) {
  const start = beginSignIn(c);
  const page = await (await fetch(start.url)).text();
  const href = new RegExp(`href="([^"]+)">${link}<`).exec(page)![1];
  return { params: new URL(href).searchParams, pending: start.pending };
}
const kind = (expected: string) => (e: unknown) => e instanceof OAuthError && e.kind === expected;

test('settings: off when absent, a problem when incomplete or unsafe', () => {
  assert.deepEqual(readOAuthConfig({ APP_URL: 'https://x.ac.th' }), {});
  const env = mockEnv('https://sso.example.ac.th', 'https://time.example.ac.th/');
  assert.equal(readOAuthConfig(env).config?.redirectUri, 'https://time.example.ac.th/login/sso/callback');
  assert.match(readOAuthConfig({ ...env, OAUTH_CLIENT_SECRET: '' }).problem!, /OAUTH_CLIENT_SECRET/);
  assert.match(readOAuthConfig({ ...env, OAUTH_TOKEN_URL: 'http://sso.example.ac.th/token' }).problem!, /OAUTH_TOKEN_URL/);
  assert.match(readOAuthConfig({ ...env, APP_URL: 'nonsense' }).problem!, /APP_URL/);
  assert.match(readOAuthConfig({ ...env, OAUTH_TOKEN_AUTH: 'other' }).problem!, /OAUTH_TOKEN_AUTH/);
});

test('signs in with either way of sending the client secret', async () => {
  for (const tokenAuth of ['post', 'basic'] as const) {
    const c = { ...config, tokenAuth };
    const { params, pending } = await visit('T-001', c);
    assert.equal(await finishSignIn(c, params, pending), 'T-001');
    await assert.rejects(finishSignIn(c, params, pending), kind('failed')); // a code works once
  }
});

test('refuses a missing or different state, and reports a cancelled sign-in', async () => {
  const { params, pending } = await visit('T-001');
  await assert.rejects(finishSignIn(config, params, undefined), kind('expired'));
  await assert.rejects(finishSignIn(config, params, 'garbage'), kind('expired'));
  await assert.rejects(finishSignIn(config, params, beginSignIn(config).pending), kind('expired'));
  const cancelled = await visit('Cancel');
  await assert.rejects(finishSignIn(config, cancelled.params, cancelled.pending), kind('cancelled'));
  assert.equal(await finishSignIn(config, params, pending), 'T-001');
});

test('reports a broken or slow service', async () => {
  for (const fail of ['token', 'userinfo', 'slow'] as const) {
    sso.fail = fail;
    const { params, pending } = await visit('T-001');
    await assert.rejects(finishSignIn(config, params, pending, 200), kind('failed'));
  }
});

test('reads the staff code as text or a number, and refuses anything else', async () => {
  const read = async (profile: unknown) => {
    sso.profile = () => profile;
    const { params, pending } = await visit('T-001');
    return finishSignIn(config, params, pending);
  };
  assert.equal(await read({ data: { staff_id: ' ๐๐12 ' } }), '0012');
  assert.equal(await read({ data: { staff_id: 12 } }), '12');
  for (const bad of [{}, null, { data: { staff_id: '' } }, { data: { staff_id: ['1'] } }, { data: { staff_id: null } }, { data: { staff_id: 'x'.repeat(65) } }]) await assert.rejects(read(bad), kind('no-code'));
});
