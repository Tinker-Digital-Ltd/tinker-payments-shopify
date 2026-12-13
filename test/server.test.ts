import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { request } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server';
import { setup, SHOP } from './helpers';

const dir = mkdtempSync(join(tmpdir(), 'mtls-'));
const sh = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
const read = (f: string) => readFileSync(join(dir, f), 'utf8');

function issue(name: string, ca: string, cn: string) {
  sh('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${cn}`);
  sh('x509', '-req', '-in', `${name}.csr`, '-CA', `${ca}.crt`, '-CAkey', `${ca}.key`, '-CAcreateserial', '-out', `${name}.crt`, '-days', '2');
}
const makeCa = (name: string) => sh('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.crt`, '-subj', `/CN=${name}`, '-days', '2');

let server: ReturnType<typeof createApp>;
let port: number;
const ADMIN = 'admin-secret';

const call = (path: string, opts: { method?: string; cert?: string; headers?: Record<string, string> } = {}) =>
  new Promise<number>((resolve, reject) => {
    const req = request(
      {
        host: 'localhost',
        port,
        path,
        method: opts.method ?? 'POST',
        ca: read('server.crt'),
        cert: opts.cert ? read(`${opts.cert}.crt`) : undefined,
        key: opts.cert ? read(`${opts.cert}.key`) : undefined,
        headers: { 'shopify-shop-domain': SHOP, ...opts.headers },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode!);
      },
    );
    req.on('error', reject);
    req.end(opts.method === 'GET' ? undefined : '{}');
  });

beforeAll(async () => {
  makeCa('shopify-ca');
  makeCa('rogue-ca');
  sh('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.crt', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-days', '2');
  issue('good', 'shopify-ca', 'shopify');
  issue('rogue', 'rogue-ca', 'shopify');
  server = createApp({
    ...setup().deps,
    adminToken: ADMIN,
    oauth: { begin: () => undefined, callback: async () => false },
    tls: { cert: read('server.crt'), key: read('server.key'), clientCa: read('shopify-ca.crt') },
  });
  await new Promise<void>((r) => server.listen(0, r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise((r) => server.close(r)));

describe('mTLS session auth', () => {
  it('refuses session requests without a client certificate', async () => {
    expect(await call('/sessions/refund')).toBe(401);
    expect(await call('/sessions/payment')).toBe(401);
  });

  it('refuses a certificate not signed by the Shopify CA', async () => {
    expect(await call('/sessions/refund', { cert: 'rogue' }).catch(() => 401)).toBe(401);
  });

  it('accepts a certificate signed by the Shopify CA', async () => {
    expect(await call('/sessions/refund', { cert: 'good' })).toBe(200);
  });

  it('keeps health and webhooks reachable without a certificate', async () => {
    expect(await call('/health', { method: 'GET' })).toBe(200);
    expect(await call(`/webhooks/tinker/${SHOP}`)).toBe(202);
  });
});

describe('admin token', () => {
  it('rejects wrong and missing tokens, accepts the right one', async () => {
    const put = (auth?: string) => call(`/admin/shops/${SHOP}`, { method: 'PUT', headers: auth ? { authorization: auth } : {} });
    expect(await put()).toBe(401);
    expect(await put('Bearer wrong')).toBe(401);
    expect(await put('Bearer x')).toBe(401);
    expect(await put(`Bearer ${ADMIN}`)).not.toBe(401);
  });
});
