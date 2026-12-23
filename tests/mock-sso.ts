// A stand-in for the university's sign-in service. Try it by hand with: node tests/mock-sso.ts
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export type MockSso = { url: string; profile: (code: string) => unknown; fail: '' | 'token' | 'userinfo' | 'slow'; close: () => void };

export async function mockSso(port = 0): Promise<MockSso> {
  const codes = new Map<string, { staff: string; challenge: string; redirect: string }>();
  const tokens = new Map<string, string>();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    const send = (status: number, body: unknown, type = 'application/json') => res.writeHead(status, { 'Content-Type': type }).end(type === 'application/json' ? JSON.stringify(body) : body);
    if (url.pathname === '/authorize') {
      const p = url.searchParams;
      const back = (extra: Record<string, string>) => `${p.get('redirect_uri')}?${new URLSearchParams({ ...extra, state: p.get('state')! })}`;
      const links = ['T-001', 'T-002', 'T-999'].map((staff) => {
        const code = randomUUID();
        codes.set(code, { staff, challenge: p.get('code_challenge')!, redirect: p.get('redirect_uri')! });
        return `<p><a href="${back({ code })}">${staff}</a></p>`;
      });
      return void send(200, `<h1>Mock SSO</h1>${links.join('')}<p><a href="${back({ error: 'access_denied' })}">Cancel</a></p>`, 'text/html');
    }
    if (url.pathname === '/token') {
      if (mock.fail === 'slow') return; // never answers
      if (mock.fail === 'token') return void send(500, {});
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const p = new URLSearchParams(Buffer.concat(chunks).toString());
      const basic = Buffer.from((req.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString();
      const known = basic === 'arit:test-secret' || (p.get('client_id') === 'arit' && p.get('client_secret') === 'test-secret');
      const grant = codes.get(p.get('code') ?? '');
      codes.delete(p.get('code') ?? '');
      const proof = createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url');
      if (!known || !grant || grant.challenge !== proof || grant.redirect !== p.get('redirect_uri')) return void send(400, { error: 'invalid_grant' });
      const token = randomUUID();
      tokens.set(token, grant.staff);
      return void send(200, { access_token: token, token_type: 'Bearer' });
    }
    if (url.pathname === '/userinfo') {
      const staff = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
      return void (mock.fail === 'userinfo' || !staff ? send(401, {}) : send(200, mock.profile(staff)));
    }
    send(404, {});
  });
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  const mock: MockSso = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    profile: (staff) => ({ data: { staff_id: staff } }),
    fail: '',
    close: () => { server.closeAllConnections(); server.close(); },
  };
  return mock;
}

export const mockEnv = (url: string, app = 'http://localhost:3100') => ({
  APP_URL: app,
  OAUTH_AUTHORIZE_URL: `${url}/authorize`,
  OAUTH_TOKEN_URL: `${url}/token`,
  OAUTH_USERINFO_URL: `${url}/userinfo`,
  OAUTH_CLIENT_ID: 'arit',
  OAUTH_CLIENT_SECRET: 'test-secret',
  OAUTH_STAFF_FIELD: 'data.staff_id',
});

if (import.meta.main) console.log('Mock SSO:', (await mockSso(4100)).url);
