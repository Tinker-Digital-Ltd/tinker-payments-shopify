import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isShopDomain } from './shopify';
import type { Store } from './types';

export interface OAuthOptions {
  apiKey: string;
  apiSecret: string;
  appUrl: string;
  store: Store;
  fetchImpl?: typeof fetch;
}

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function verifyHmac(params: URLSearchParams, secret: string): boolean {
  const hmac = params.get('hmac') ?? '';
  const message = [...params.entries()]
    .filter(([k]) => k !== 'hmac')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return safeEqual(createHmac('sha256', secret).update(message).digest('hex'), hmac);
}

export function createOAuth(opts: OAuthOptions) {
  const states = new Map<string, string>();
  const fetchImpl = opts.fetchImpl ?? fetch;

  return {
    begin(shop: string | null): string | undefined {
      if (!shop || !isShopDomain(shop)) return undefined;
      const state = randomBytes(16).toString('hex');
      states.set(state, shop);
      const q = new URLSearchParams({
        client_id: opts.apiKey,
        scope: 'write_payment_sessions',
        redirect_uri: `${opts.appUrl}/auth/callback`,
        state,
      });
      return `https://${shop}/admin/oauth/authorize?${q}`;
    },

    async callback(params: URLSearchParams): Promise<boolean> {
      const shop = params.get('shop') ?? '';
      const state = params.get('state') ?? '';
      if (!isShopDomain(shop) || states.get(state) !== shop || !states.delete(state) || !verifyHmac(params, opts.apiSecret)) return false;
      const res = await fetchImpl(`https://${shop}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: opts.apiKey, client_secret: opts.apiSecret, code: params.get('code') }),
      });
      if (!res.ok) return false;
      const { access_token } = (await res.json()) as { access_token: string };
      const existing = opts.store.getShop(shop);
      opts.store.putShop(shop, {
        environment: 'sandbox',
        publicKey: '',
        secretKey: '',
        gateway: 'paystack',
        webhookSecret: '',
        ...existing,
        accessToken: access_token,
      });
      return true;
    },
  };
}
