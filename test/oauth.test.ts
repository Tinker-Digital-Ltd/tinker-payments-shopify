import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createOAuth } from '../src/oauth';
import { JsonStore } from '../src/store';

const SHOP = 'demo.myshopify.com';
const sign = (p: Record<string, string>, secret = 'sec') => {
  const msg = Object.entries(p).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  return new URLSearchParams({ ...p, hmac: createHmac('sha256', secret).update(msg).digest('hex') });
};

function setup() {
  const store = new JsonStore();
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ access_token: 'tok' }) });
  const oauth = createOAuth({ apiKey: 'k', apiSecret: 'sec', appUrl: 'https://app.test', store, fetchImpl: fetchImpl as unknown as typeof fetch });
  const state = new URL(oauth.begin(SHOP)!).searchParams.get('state')!;
  return { store, oauth, state, fetchImpl };
}

describe('oauth', () => {
  it('rejects invalid shops', () => {
    expect(setup().oauth.begin('evil.com')).toBeUndefined();
  });

  it('installs with valid hmac and state, once', async () => {
    const t = setup();
    const params = sign({ shop: SHOP, state: t.state, code: 'c' });
    expect(await t.oauth.callback(params)).toBe(true);
    expect(t.store.getShop(SHOP)?.accessToken).toBe('tok');
    expect(await t.oauth.callback(params)).toBe(false);
  });

  it('rejects a bad hmac', async () => {
    const t = setup();
    const params = sign({ shop: SHOP, state: t.state, code: 'c' }, 'other');
    expect(await t.oauth.callback(params)).toBe(false);
    expect(t.fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects an unknown state or a state issued for another shop', async () => {
    const t = setup();
    expect(await t.oauth.callback(sign({ shop: SHOP, state: 'nope', code: 'c' }))).toBe(false);
    expect(await t.oauth.callback(sign({ shop: 'other.myshopify.com', state: t.state, code: 'c' }))).toBe(false);
  });
});
